import type { Locale } from "@/lib/i18n/types";

export const GOOGLE_OIDC_AUTH_ENDPOINT =
  "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_CALLBACK_PATH = "/auth/google-callback";
export const GOOGLE_OIDC_STORAGE_KEY = "soisan_google_oidc_v1";
export const GOOGLE_OIDC_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

const GOOGLE_CLIENT_ID_PATTERN =
  /^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/;

export interface GoogleNoncePair {
  rawNonce: string;
  hashedNonce: string;
}

export interface StoredGoogleOidcState {
  state: string;
  rawNonce: string;
  createdAt: number;
  next?: string;
}

export interface ParsedGoogleOidcHash {
  idToken: string | null;
  state: string | null;
  error: string | null;
  errorDescription: string | null;
}

/**
 * Returns the exact Vietnamese label for the custom Google auth button
 * matching the active tab ("Đăng nhập" vs "Đăng ký mới").
 */
export function getGoogleButtonLabel(
  mode: "login" | "signup",
  locale: Locale = "vi"
): string {
  if (locale === "en") {
    return mode === "login" ? "Continue with Google" : "Sign up with Google";
  }
  return mode === "login"
    ? "Đăng nhập nhanh với Google"
    : "Đăng ký nhanh với Google";
}

/**
 * Validates and normalizes a public Google OAuth Web Client ID.
 * Returns null if missing, placeholder, or malformed.
 */
export function resolveGoogleClientId(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 256) return null;
  if (!GOOGLE_CLIENT_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Generates a cryptographically strong random hex string.
 */
export function generateRawNonce(byteLength = 32): string {
  const safeBytes = Math.max(16, Math.min(64, Math.floor(byteLength)));
  const buffer = new Uint8Array(safeBytes);
  crypto.getRandomValues(buffer);
  return bytesToHex(buffer);
}

/**
 * Computes lowercase SHA-256 hex digest using Web Crypto API.
 * Supabase's signInWithIdToken hashes the raw nonce with SHA-256 hex
 * and compares it against the nonce claim embedded in Google's ID token.
 */
export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Generates a matched pair of { rawNonce, hashedNonce } for Google OIDC + Supabase signInWithIdToken.
 * Pass hashedNonce to Google's authorization URL and rawNonce to supabase.auth.signInWithIdToken().
 */
export async function createGoogleNoncePair(): Promise<GoogleNoncePair> {
  const rawNonce = generateRawNonce(32);
  const hashedNonce = await sha256Hex(rawNonce);
  return { rawNonce, hashedNonce };
}

/**
 * Builds the direct Google OpenID Connect authorization URL redirecting back to
 * `<origin>/auth/google-callback` so Google's account picker displays our own
 * custom domain (soisan.io.vn) while letting us render a 100% native UI button.
 */
export function buildGoogleOidcAuthorizeUrl(params: {
  clientId: string;
  origin: string;
  hashedNonce: string;
  state: string;
}): string {
  const cleanOrigin = params.origin.trim().replace(/\/+$/, "");
  const url = new URL(GOOGLE_OIDC_AUTH_ENDPOINT);
  url.searchParams.set("client_id", params.clientId.trim());
  url.searchParams.set("redirect_uri", `${cleanOrigin}${GOOGLE_CALLBACK_PATH}`);
  url.searchParams.set("response_type", "id_token");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("nonce", params.hashedNonce);
  url.searchParams.set("state", params.state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

/**
 * Safely parses URL fragment parameters returned by Google OIDC (`#id_token=...&state=...`).
 */
export function parseGoogleOidcHashFragment(
  rawHash: string
): ParsedGoogleOidcHash {
  const cleaned = rawHash.trim().replace(/^#/, "");
  if (!cleaned) {
    return { idToken: null, state: null, error: null, errorDescription: null };
  }
  const params = new URLSearchParams(cleaned);
  return {
    idToken: params.get("id_token")?.trim() || null,
    state: params.get("state")?.trim() || null,
    error: params.get("error")?.trim() || null,
    errorDescription: params.get("error_description")?.trim() || null,
  };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function looksLikeJwt(token: string): boolean {
  const parts = token.split(".");
  return (
    parts.length === 3 &&
    parts.every((part) => part.length > 0 && /^[A-Za-z0-9_-]+$/.test(part))
  );
}

/**
 * Validates the OIDC callback fragment against the stored CSRF state & nonce pair.
 */
export function validateGoogleOidcCallback(params: {
  parsed: ParsedGoogleOidcHash;
  stored: StoredGoogleOidcState | null;
  nowMs?: number;
  locale?: Locale;
}):
  | { ok: true; idToken: string; rawNonce: string }
  | { ok: false; code: string; message: string } {
  const { parsed, stored, nowMs = Date.now(), locale = "vi" } = params;
  const isEn = locale === "en";

  if (parsed.error) {
    if (parsed.error === "access_denied") {
      return {
        ok: false,
        code: "google_cancelled",
        message: isEn
          ? "You cancelled Google Sign-In."
          : "Bạn đã hủy đăng nhập bằng Google.",
      };
    }
    if (parsed.error === "redirect_uri_mismatch") {
      return {
        ok: false,
        code: "google_redirect_mismatch",
        message: isEn
          ? "Google callback URI is not configured in Google Cloud Console. Please try again shortly."
          : "Đường dẫn callback Google chưa được khai báo trên Google Cloud Console. Vui lòng thử lại sau ít phút.",
      };
    }
    return {
      ok: false,
      code: "google_auth_failed",
      message: isEn
        ? "Could not complete Google Sign-In. Please try again."
        : "Không thể hoàn tất đăng nhập Google. Vui lòng thử lại.",
    };
  }

  if (
    !stored ||
    !stored.state ||
    !stored.rawNonce ||
    !Number.isFinite(stored.createdAt)
  ) {
    return {
      ok: false,
      code: "google_state_missing",
      message: isEn
        ? "Your Google sign-in session expired or was opened in another tab. Please click Sign in with Google again."
        : "Phiên đăng nhập Google đã hết hạn hoặc mở ở tab khác. Vui lòng bấm đăng nhập Google lại.",
    };
  }

  const ageMs = nowMs - stored.createdAt;
  if (ageMs < -60_000 || ageMs > GOOGLE_OIDC_MAX_AGE_MS) {
    return {
      ok: false,
      code: "google_state_expired",
      message: isEn
        ? "Your Google sign-in session has expired. Please try again."
        : "Phiên đăng nhập Google đã hết hạn. Vui lòng thử lại.",
    };
  }

  if (!parsed.state || !constantTimeEqual(parsed.state, stored.state)) {
    return {
      ok: false,
      code: "google_state_mismatch",
      message: isEn
        ? "Google sign-in security state did not match. Please try again."
        : "Xác thực bảo mật phiên đăng nhập Google không khớp. Vui lòng thử lại.",
    };
  }

  if (!parsed.idToken || !looksLikeJwt(parsed.idToken)) {
    return {
      ok: false,
      code: "google_token_invalid",
      message: isEn
        ? "Did not receive a valid authentication token from Google. Please try again."
        : "Không nhận được mã xác thực hợp lệ từ Google. Vui lòng thử lại.",
    };
  }

  return {
    ok: true,
    idToken: parsed.idToken,
    rawNonce: stored.rawNonce,
  };
}

/**
 * Maps Supabase / Google ID token sign-in errors into clear localized messages.
 */
export function mapGoogleIdTokenError(
  rawMessage: string,
  locale: Locale = "vi"
): string {
  const isEn = locale === "en";
  const lower = rawMessage.toLowerCase();
  if (lower.includes("banned")) {
    return isEn
      ? "This account has been suspended. Please contact support@soisan.io.vn for assistance."
      : "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ hỗ trợ qua email support@soisan.io.vn.";
  }
  if (lower.includes("provider is not enabled")) {
    return isEn
      ? "Google Sign-In is not enabled in Supabase Dashboard (Authentication → Providers → Google)."
      : "Đăng nhập Google chưa được bật trong Supabase Dashboard (Authentication → Providers → Google).";
  }
  if (lower.includes("nonce")) {
    return isEn
      ? "Google verification session expired. Please click Sign in with Google again."
      : "Phiên xác thực Google đã hết hạn. Vui lòng bấm đăng nhập Google lại một lần nữa.";
  }
  if (
    lower.includes("unacceptable audience") ||
    lower.includes("invalid id token") ||
    lower.includes("client_id")
  ) {
    return isEn
      ? "Google Client ID configuration does not match between the web app and Supabase. Please contact support."
      : "Cấu hình Google Client ID chưa khớp giữa website và Supabase. Vui lòng liên hệ quản trị viên.";
  }
  return (
    rawMessage ||
    (isEn
      ? "Could not authenticate your Google account right now. Please try again."
      : "Không thể xác thực tài khoản Google lúc này. Vui lòng thử lại.")
  );
}
