import { NextResponse } from "next/server";
import { getRequestLocale } from "@/lib/i18n/locale-manager";
import type { Locale } from "@/lib/i18n/types";

const STRICT_EMAIL_REGEX =
  /^[^\s@%*\\"'<>,;()[\]]+@[^\s@%*\\"'<>,;()[\]]+\.[^\s@%*\\"'<>,;()[\]]{2,}$/;

/**
 * Validates an email strictly and produces a wildcard-safe PostgreSQL ILIKE pattern
 * where `%`, `_`, and `\` are escaped so they can NEVER act as SQL pattern wildcards.
 */
export function validateAndNormalizeEmail(
  raw: unknown,
  locale: Locale = "vi"
):
  | { ok: true; email: string; ilikePattern: string }
  | { ok: false; error: string } {
  const email = String(raw ?? "")
    .trim()
    .toLowerCase();

  if (!email || email.length > 254 || !STRICT_EMAIL_REGEX.test(email)) {
    return {
      ok: false,
      error:
        locale === "en"
          ? "Please enter a valid email address."
          : "Vui lòng nhập địa chỉ email hợp lệ.",
    };
  }

  const ilikePattern = email.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return { ok: true, email, ilikePattern };
}

function parseHttpOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * CSRF defense-in-depth for cookie-authenticated mutating routes (POST / PATCH / DELETE).
 * - Blocks any request flagged `Sec-Fetch-Site: cross-site`.
 * - Verifies `Origin` (or fallback `Referer`) matches the canonical request host / configured site origin.
 */
export function verifySameOriginRequest(
  request: Request,
  configuredSiteUrl: string | null | undefined = process.env.NEXT_PUBLIC_SITE_URL
): { ok: true } | { ok: false; reason: string } {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return { ok: false, reason: "cross_site_fetch_metadata" };
  }

  const allowedOrigins = new Set<string>();
  const reqOrigin = parseHttpOrigin(request.url);
  if (reqOrigin) allowedOrigins.add(reqOrigin);

  const siteOrigin = parseHttpOrigin(configuredSiteUrl);
  if (siteOrigin) allowedOrigins.add(siteOrigin);

  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = fwdHost || request.headers.get("host")?.trim();
  if (host) {
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (reqOrigin?.startsWith("https://") ? "https" : "http");
    const hostOrigin = parseHttpOrigin(`${proto}://${host}`);
    if (hostOrigin) allowedOrigins.add(hostOrigin);
  }

  const originHeader = request.headers.get("origin");
  if (originHeader !== null && originHeader.trim() !== "") {
    const parsedOrigin = parseHttpOrigin(originHeader);
    if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
      return { ok: false, reason: "origin_mismatch" };
    }
    return { ok: true };
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null && refererHeader.trim() !== "") {
    const parsedReferer = parseHttpOrigin(refererHeader);
    if (!parsedReferer || !allowedOrigins.has(parsedReferer)) {
      return { ok: false, reason: "referer_mismatch" };
    }
    return { ok: true };
  }

  return { ok: true };
}

/**
 * Convenience guard for cookie-authenticated POST/PATCH/DELETE route handlers.
 * Returns a 403 NextResponse if the request fails same-origin CSRF validation, otherwise null.
 */
export function rejectCrossOriginRequest(request: Request): NextResponse | null {
  const check = verifySameOriginRequest(request);
  if (check.ok) return null;
  const locale = getRequestLocale(request);
  return NextResponse.json(
    {
      ok: false,
      error:
        locale === "en"
          ? "Request rejected for security reasons (invalid origin)."
          : "Yêu cầu bị từ chối vì lý do bảo mật (nguồn gốc không hợp lệ).",
    },
    { status: 403 }
  );
}

const IPV4_PATTERN =
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_PATTERN = /^[0-9a-fA-F:]{2,45}$/;
const CF_RAY_PATTERN = /^[0-9a-fA-F]{16}-[A-Z]{3}$/;

function isSyntacticallyValidIp(raw: string): boolean {
  if (!raw || raw.length > 45) return false;
  if (IPV4_PATTERN.test(raw)) return true;
  return raw.includes(":") && IPV6_PATTERN.test(raw);
}

function isDirectNonCloudflareHost(request: Request): boolean {
  const hostHeader = (
    request.headers.get("x-forwarded-host")?.split(",")[0] ||
    request.headers.get("host") ||
    ""
  )
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");

  const hostname =
    hostHeader ||
    (() => {
      try {
        return new URL(request.url).hostname.toLowerCase();
      } catch {
        return "";
      }
    })();

  if (!hostname) return true;
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.endsWith(".vercel.app")
  );
}

/**
 * Extracts client IP preferring Cloudflare's edge header (when proxied via Orange Cloud on custom domain)
 * and Vercel's trusted edge proxy header over client-spoofable x-forwarded-for.
 */
export function getTrustedClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  const cfRay = request.headers.get("cf-ray")?.trim();
  if (
    cfIp &&
    cfRay &&
    CF_RAY_PATTERN.test(cfRay) &&
    isSyntacticallyValidIp(cfIp) &&
    !isDirectNonCloudflareHost(request)
  ) {
    return cfIp;
  }

  const vercelFwd = request.headers.get("x-vercel-forwarded-for");
  if (vercelFwd) {
    const ip = vercelFwd.split(",")[0]?.trim();
    if (ip) return ip;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    const ip = fwd.split(",")[0]?.trim();
    if (ip) return ip;
  }

  return "local";
}

export interface BoundedRateLimiter {
  check: (key: string, nowMs?: number) => boolean;
  size: () => number;
}

/**
 * Memory-bounded sliding-window rate limiter that prunes expired entries automatically
 * so high-cardinality IP scans can never cause unbounded RAM growth.
 */
export function createBoundedRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  maxEntries?: number;
}): BoundedRateLimiter {
  const { maxRequests, windowMs, maxEntries = 2000 } = options;
  const store = new Map<string, { count: number; resetAt: number }>();

  const prune = (now: number) => {
    for (const [k, entry] of store.entries()) {
      if (now > entry.resetAt) {
        store.delete(k);
      }
    }
    // If still above capacity under active flood, evict oldest entries (FIFO Map order)
    while (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  };

  return {
    check(key: string, nowMs: number = Date.now()): boolean {
      const existing = store.get(key);
      if (!existing || nowMs > existing.resetAt) {
        if (store.size >= maxEntries) {
          prune(nowMs);
        }
        store.set(key, { count: 1, resetAt: nowMs + windowMs });
        return true;
      }
      if (existing.count >= maxRequests) {
        return false;
      }
      existing.count += 1;
      return true;
    },
    size(): number {
      return store.size;
    },
  };
}
