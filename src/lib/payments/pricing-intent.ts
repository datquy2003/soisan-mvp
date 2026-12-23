import type { BillingCycleMonths, PaidPlanCode } from "@/lib/db/types";
import { BILLING_CYCLES } from "@/lib/payments/vietqr";
import { sanitizeNextPath } from "@/lib/security/url-safety";

export interface PricingAuthIntent {
  plan: PaidPlanCode;
  months: BillingCycleMonths;
}

const DISALLOWED_POST_LOGIN_PREFIXES = [
  "/login",
  "/auth/",
  "/banned",
  "/reset-password",
  "/link-expired",
];

/**
 * Builds the canonical internal return URL to `/pricing` preserving the
 * plan and billing cycle the guest clicked before authenticating.
 */
export function buildPricingReturnPath(
  plan: PaidPlanCode,
  months: BillingCycleMonths
): string {
  return `/pricing?plan=${plan}&months=${months}`;
}

/**
 * Builds the `/login` href for the Guest Pricing Auth Modal, opening either
 * the "Đăng nhập" or "Đăng ký mới" tab and preserving safe return-to-pricing intent.
 */
export function buildLoginHrefForPricingIntent(
  mode: "login" | "signup",
  plan: PaidPlanCode,
  months: BillingCycleMonths
): string {
  const nextPath = buildPricingReturnPath(plan, months);
  return `/login?mode=${mode}&next=${encodeURIComponent(nextPath)}`;
}

/**
 * Safely parses `?plan=pro|agency&months=1|3|6|12` from a URL query string.
 * Invalid or tampered parameters are cleanly ignored (`null`).
 */
export function parsePricingIntentFromSearch(search: string): {
  plan: PaidPlanCode | null;
  months: BillingCycleMonths | null;
} {
  const params = new URLSearchParams(search);
  const rawPlan = params.get("plan")?.trim().toLowerCase();
  const plan: PaidPlanCode | null =
    rawPlan === "pro" || rawPlan === "agency" ? rawPlan : null;

  const rawMonths = Number(params.get("months"));
  const months: BillingCycleMonths | null = BILLING_CYCLES.includes(
    rawMonths as BillingCycleMonths
  )
    ? (rawMonths as BillingCycleMonths)
    : null;

  return { plan, months };
}

/**
 * Resolves a strictly safe internal post-login redirect path.
 * - Blocks open redirects (`//evil.com`, `https://evil.com`, `/\evil.com`)
 * - Blocks auth/error loops (`/login`, `/auth/*`, `/banned`, `/reset-password`, `/link-expired`)
 * - Falls back cleanly to `/dashboard`.
 */
export function resolveSafePostLoginRedirect(
  rawNext: string | null | undefined
): string {
  const sanitized = sanitizeNextPath(rawNext?.trim());
  const pathname = (sanitized.split("?")[0] || "/").toLowerCase();
  for (const prefix of DISALLOWED_POST_LOGIN_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix)) {
      return "/dashboard";
    }
  }
  return sanitized;
}

export const PENDING_SIGNUP_PRICING_NEXT_KEY = "soisan_pending_pricing_next_v1";
const PENDING_SIGNUP_PRICING_TTL_MS = 30 * 60 * 1000; // 30 minutes (matches email verify window)

/**
 * Persists a guest's pricing destination across the Email Sign-Up -> Gmail Verify -> Login loop.
 * Only saves `/pricing...` paths; expires cleanly after 30 minutes.
 */
export function savePendingSignupPricingNext(
  nextPath: string,
  nowMs: number = Date.now()
): void {
  if (typeof window === "undefined") return;
  const safe = resolveSafePostLoginRedirect(nextPath);
  if (!safe.startsWith("/pricing")) return;
  try {
    window.localStorage.setItem(
      PENDING_SIGNUP_PRICING_NEXT_KEY,
      JSON.stringify({ next: safe, exp: nowMs + PENDING_SIGNUP_PRICING_TTL_MS })
    );
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

/**
 * Reads (without necessarily losing on re-render) a pending pricing destination saved during signup.
 */
export function readPendingSignupPricingNext(
  nowMs: number = Date.now()
): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PENDING_SIGNUP_PRICING_NEXT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { next?: unknown; exp?: unknown };
    if (
      typeof parsed?.next !== "string" ||
      typeof parsed?.exp !== "number" ||
      nowMs >= parsed.exp
    ) {
      window.localStorage.removeItem(PENDING_SIGNUP_PRICING_NEXT_KEY);
      return null;
    }
    const safe = resolveSafePostLoginRedirect(parsed.next);
    return safe.startsWith("/pricing") ? safe : null;
  } catch {
    return null;
  }
}

export function clearPendingSignupPricingNext(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_SIGNUP_PRICING_NEXT_KEY);
  } catch {
    // Ignore storage errors
  }
}
