import type { PlanTier, UserRole } from "@/lib/db/types";

/**
 * Edge-runtime & Node.js compatible HMAC-SHA256 signed cookies for:
 * 1) Zero-flicker SSR Header Snapshot (`soisan_hdr_v1`)
 * 2) Single-use Password Reset Gate (`soisan_pw_reset_gate`)
 * 3) Direct-URL-blocked Expired Link Gate (`soisan_link_expired_gate`)
 * 4) Verified-While-Signed-In Notice Gate (`soisan_auth_notice_gate`)
 * 5) Cross-Account Recovery Switch Gate (`soisan_pending_recovery`)
 * 6) Server-Verified Login Flash Banner (`soisan_auth_flash`)
 * 7) Google OIDC Callback Gate (`soisan_google_oidc_gate`)
 *
 * Uses ONLY Web Crypto API (`crypto.subtle`) — safe in Next.js Edge Middleware.
 */

export const HEADER_SNAPSHOT_COOKIE = "soisan_hdr_v1";
export const HEADER_SNAPSHOT_INTERNAL_HEADER = "x-soisan-hdr-v1";
export const PW_RESET_GATE_COOKIE = "soisan_pw_reset_gate";
export const LINK_EXPIRED_GATE_COOKIE = "soisan_link_expired_gate";
export const AUTH_NOTICE_GATE_COOKIE = "soisan_auth_notice_gate";
export const PENDING_RECOVERY_COOKIE = "soisan_pending_recovery";
export const AUTH_FLASH_COOKIE = "soisan_auth_flash";
export const BANNED_GATE_COOKIE = "soisan_banned_gate";
export const GOOGLE_OIDC_GATE_COOKIE = "soisan_google_oidc_gate";

export const HEADER_SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000; // 24h
export const PW_RESET_GATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const LINK_EXPIRED_GATE_TTL_MS = 90 * 1000; // 90 seconds
export const AUTH_NOTICE_GATE_TTL_MS = 3 * 60 * 1000; // 3 minutes
export const PENDING_RECOVERY_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const AUTH_FLASH_TTL_MS = 90 * 1000; // 90 seconds
export const BANNED_GATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const GOOGLE_OIDC_GATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const MAX_FUTURE_SKEW_MS = 5_000;

export interface HeaderSnapshotPayload {
  uid: string;
  n: string;
  e: string;
  t: PlanTier;
  r: UserRole;
  /** Only short HTTPS avatar URLs (e.g. Google); data URLs stay client-hydrated */
  a?: string | null;
  /** True when user has a non-HTTPS (e.g. data:image) custom avatar to prevent initials flash during hydration */
  ha?: boolean;
}

export interface PasswordResetGatePayload {
  uid: string;
  email: string;
  jti: string;
}

export interface LinkExpiredGatePayload {
  kind: "signup" | "recovery" | "generic";
}

export interface AuthNoticeGatePayload {
  kind: "verified_while_signed_in";
  targetEmail: string;
  currentEmail: string;
}

export interface PendingRecoveryPayload {
  tokenHash: string;
  tokenType: "recovery";
  currentUserId: string;
  currentEmail: string;
}

export interface AuthFlashPayload {
  kind: "email_verified" | "password_reset_ok" | "account_removed";
  email?: string;
}

export interface GoogleOidcGatePayload {
  jti: string;
}

export type VerifiedGateEnvelope<T> = T & { iat: number; exp: number };

export function getAuthGateSecret(): string | null {
  const secret =
    process.env.AUTH_GATE_SECRET?.trim() ||
    process.env.BAN_COOKIE_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  return secret.length >= 16 ? secret : null;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64url: string): string | null {
  try {
    const padded = b64url
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(b64url.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

async function hmacSha256Hex(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return bytesToHex(new Uint8Array(sigBuffer));
}

export function generateRandomJti(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function signGateToken<T extends object>(params: {
  scope: string;
  data: T;
  ttlMs: number;
  secret: string;
  nowMs?: number;
}): Promise<string> {
  const iat = Math.floor(params.nowMs ?? Date.now());
  const exp = iat + Math.max(1_000, Math.floor(params.ttlMs));
  const envelope: VerifiedGateEnvelope<T> = { ...params.data, iat, exp };
  const encoded = toBase64Url(JSON.stringify(envelope));
  const sig = await hmacSha256Hex(`${params.scope}:${encoded}`, params.secret);
  return `${encoded}.${sig}`;
}

export async function verifyGateToken<T extends object>(params: {
  scope: string;
  token: string | undefined | null;
  secret: string | null;
  nowMs?: number;
}): Promise<VerifiedGateEnvelope<T> | null> {
  const { scope, token, secret } = params;
  const nowMs = params.nowMs ?? Date.now();
  if (!token || !secret) return null;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf(".")) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[0-9a-f]{64}$/i.test(sig)) {
    return null;
  }

  const expectedSig = await hmacSha256Hex(`${scope}:${encoded}`, secret);
  if (!timingSafeEqualHex(sig.toLowerCase(), expectedSig)) {
    return null;
  }

  const rawJson = fromBase64Url(encoded);
  if (!rawJson) return null;

  try {
    const parsed = JSON.parse(rawJson) as Partial<VerifiedGateEnvelope<T>>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number" ||
      !Number.isFinite(parsed.iat) ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.iat > nowMs + MAX_FUTURE_SKEW_MS) return null;
    if (nowMs >= parsed.exp) return null;
    return parsed as VerifiedGateEnvelope<T>;
  } catch {
    return null;
  }
}

export function compactHttpsAvatarForHeader(
  avatarUrl: string | null | undefined
): string | null {
  if (!avatarUrl) return null;
  const trimmed = avatarUrl.trim();
  if (trimmed.startsWith("https://") && trimmed.length <= 300) {
    return trimmed;
  }
  return null;
}

/**
 * Deterministic 32-bit FNV-1a hex fingerprint (Edge & browser safe, 0 dependencies)
 * scoped to `userId` + `avatarDataUrl` so each user/image pair gets a unique, immutable cache key.
 */
export function computeAvatarVersionHash(
  userId: string,
  avatarDataUrl: string
): string {
  const input = `${userId}:${avatarDataUrl}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Resolves a tiny, SSR-cookie-safe avatar `src` for `<AppHeader>`:
 * - `https://...` (e.g. Google OAuth avatar, <=300 chars) -> returned verbatim.
 * - `data:image/(webp|jpeg|png);base64,...` -> `/api/profile/avatar?v=<8hex>` (~29 bytes!),
 *   allowing byte-0 SSR rendering + immutable browser HTTP caching with zero flash on F5.
 * - Empty / null -> `null` (renders crisp user initials immediately).
 */
export function resolveHeaderAvatarSrc(
  userId: string | null | undefined,
  avatarUrl: string | null | undefined
): string | null {
  if (!avatarUrl) return null;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return null;

  const compactHttps = compactHttpsAvatarForHeader(trimmed);
  if (compactHttps) return compactHttps;

  if (userId && /^data:image\/(?:webp|jpeg|jpg|png);base64,/i.test(trimmed)) {
    const v = computeAvatarVersionHash(userId, trimmed);
    return `/api/profile/avatar?v=${v}`;
  }

  return null;
}

export const AVATAR_CACHE_STORAGE_KEY = "soisan_avt_cache_v1";

export function extractAvatarVersionFromHeaderSrc(
  headerAvatarSrc: string | null | undefined
): string | null {
  if (!headerAvatarSrc) return null;
  const match = headerAvatarSrc
    .trim()
    .match(/^\/api\/profile\/avatar\?v=([0-9a-f]{8})$/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Tiny synchronous `<head>` init script (mirrors `buildThemeInitScript()`) that paints
 * the exact version-matched avatar from `localStorage` into `--soisan-hdr-avt` BEFORE
 * first paint — eliminating the brief blank/white circle on iOS Safari pull-to-refresh
 * and hard F5 while `/api/profile/avatar?v=<hash>` revalidates!
 * Strictly matches `c.v === expectedVersion` so stale/other-user avatars NEVER appear.
 */
export function buildAvatarInitScript(
  headerAvatarSrc: string | null | undefined
): string {
  const version = extractAvatarVersionFromHeaderSrc(headerAvatarSrc);
  if (!version) return "";
  return `(function(){try{var raw=localStorage.getItem(${JSON.stringify(AVATAR_CACHE_STORAGE_KEY)});if(!raw)return;var c=JSON.parse(raw);if(c&&c.v===${JSON.stringify(version)}&&typeof c.d==="string"&&/^data:image\\/(?:webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/i.test(c.d)){document.documentElement.style.setProperty("--soisan-hdr-avt",'url("'+c.d+'")');}}catch(e){}})();`;
}

/**
 * Synchronizes the client-side pre-paint avatar cache (`localStorage` + CSS variable)
 * with the authoritative profile state. Automatically clears on sign-out, avatar deletion,
 * or non-data-URL avatars so stale images can never linger.
 */
export function syncClientAvatarCache(
  userId: string | null | undefined,
  avatarUrl: string | null | undefined
): void {
  if (typeof window === "undefined") return;
  const trimmed = (avatarUrl ?? "").trim();
  const isSafeDataImage =
    Boolean(userId) &&
    /^data:image\/(?:webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/i.test(trimmed);

  if (isSafeDataImage && userId) {
    const v = computeAvatarVersionHash(userId, trimmed);
    try {
      window.localStorage.setItem(
        AVATAR_CACHE_STORAGE_KEY,
        JSON.stringify({ v, d: trimmed })
      );
    } catch {
      // Ignore storage quota errors
    }
    document.documentElement.style.setProperty(
      "--soisan-hdr-avt",
      `url("${trimmed}")`
    );
    return;
  }

  try {
    window.localStorage.removeItem(AVATAR_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  document.documentElement.style.removeProperty("--soisan-hdr-avt");
}

export function hasDeferredHeaderAvatar(
  avatarUrl: string | null | undefined,
  userId?: string | null
): boolean {
  if (!avatarUrl) return false;
  const trimmed = avatarUrl.trim();
  if (!trimmed) return false;
  return resolveHeaderAvatarSrc(userId ?? null, trimmed) === null;
}

export function isAuthBannedError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === "user_banned") return true;
  const msg = (error.message ?? "").toLowerCase();
  return msg.includes("user is banned") || msg.includes("banned");
}

/**
 * Distinguishes transient network/5xx/timeout errors from definitive GoTrue
 * token/session invalidation (400/401/403) so brief mobile 5G wake-up hiccups
 * NEVER wipe valid cookies or falsely kick out signed-in users.
 */
export function isTransientAuthError(
  error:
    | { name?: string; status?: number; code?: string; message?: string }
    | null
    | undefined
): boolean {
  if (!error) return false;
  if (typeof error.status === "number") {
    if (error.status >= 500 || error.status === 429 || error.status === 0) {
      return true;
    }
    if (error.status >= 400 && error.status < 500) {
      return false;
    }
  }
  if (error.name === "AuthRetryableFetchError") return true;
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("aborted") ||
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504")
  );
}

/**
 * Detects concurrent refresh-token rotation collisions (`400 refresh_token_not_found` /
 * `refresh_token_already_used`) when Chrome's `autoRefreshToken` and a parallel Next.js
 * SSR/API request attempt to rotate an expiring 1-hour JWT simultaneously.
 * Server middleware & background status probes must defer to the browser client's
 * single-tab mutex rather than wiping cookies or falsely treating the account as deleted.
 */
export function isRefreshTokenRaceError(
  error:
    | { name?: string; status?: number; code?: string; message?: string }
    | null
    | undefined
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toLowerCase();
  if (
    code === "refresh_token_not_found" ||
    code === "refresh_token_already_used"
  ) {
    return true;
  }
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("refresh token not found") ||
    msg.includes("refresh token already used") ||
    msg.includes("invalid refresh token")
  );
}

export function buildGateCookieOptions(params: {
  isSecure: boolean;
  maxAgeSeconds: number;
}) {
  const maxAge = Math.max(0, Math.floor(params.maxAgeSeconds));
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: params.isSecure,
    path: "/",
    maxAge,
    // Always include Expires=Epoch on deletion so Next.js 15 appendMutableCookies
    // never drops Max-Age=0 when merging Route Handler cookies with `cookies()`.
    ...(maxAge === 0 ? { expires: new Date(0) } : {}),
  };
}
