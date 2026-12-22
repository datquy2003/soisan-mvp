export const GOOGLE_GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

const GOOGLE_CLIENT_ID_PATTERN =
  /^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/;

export interface GoogleNoncePair {
  rawNonce: string;
  hashedNonce: string;
}

export interface GsiButtonRenderOptions {
  type: "standard";
  theme: "outline";
  size: "large" | "medium";
  text: "signin" | "continue_with";
  shape: "rectangular";
  logo_alignment: "center";
  width: number;
  locale: "vi";
}

/**
 * Validates and normalizes a public Google OAuth Web Client ID.
 * Returns null if missing, placeholder, or malformed.
 */
export function resolveGoogleClientId(
  raw?: string | null
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 256) return null;
  if (!GOOGLE_CLIENT_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/**
 * Computes a safe pixel width for Google's renderButton iframe (GIS accepts 200..400px).
 * Subtracts Google's ~20px outer iframe shadow/margin padding so the rendered iframe
 * never clips inside narrow mobile containers (e.g. Samsung S22 360px, iPhone 14 390px).
 */
export function computeGsiButtonWidth(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return 260;
  }
  const innerBudget = Math.floor(containerWidth) - 20;
  return Math.max(200, Math.min(360, innerBudget));
}

/**
 * Builds responsive Google Identity Services renderButton options.
 * - Uses the universal high-contrast "outline" theme so the Google button renders
 *   cleanly on both Light and Dark surfaces without dark-iframe corner artifacts
 *   or teardown errors when toggling themes.
 * - On narrow mobile containers (< 340px), uses the compact medium "signin" label
 *   so Vietnamese button text + Google G icon never clip.
 */
export function buildGsiRenderOptions(
  containerWidth: number
): GsiButtonRenderOptions {
  const isCompact = !Number.isFinite(containerWidth) || containerWidth < 340;
  const width = computeGsiButtonWidth(containerWidth);
  return {
    type: "standard",
    theme: "outline",
    size: isCompact ? "medium" : "large",
    text: isCompact ? "signin" : "continue_with",
    shape: "rectangular",
    logo_alignment: "center",
    width,
    locale: "vi",
  };
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Generates a cryptographically strong random hex nonce.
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
 * Generates a matched pair of { rawNonce, hashedNonce } for Google GIS + Supabase signInWithIdToken.
 * Pass hashedNonce to google.accounts.id.initialize() and rawNonce to supabase.auth.signInWithIdToken().
 */
export async function createGoogleNoncePair(): Promise<GoogleNoncePair> {
  const rawNonce = generateRawNonce(32);
  const hashedNonce = await sha256Hex(rawNonce);
  return { rawNonce, hashedNonce };
}

/**
 * Maps Supabase / Google ID token sign-in errors into clear Vietnamese messages.
 */
export function mapGoogleIdTokenError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("banned")) {
    return "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ hỗ trợ qua email support@soisan.io.vn.";
  }
  if (lower.includes("provider is not enabled")) {
    return "Đăng nhập Google chưa được bật trong Supabase Dashboard (Authentication → Providers → Google).";
  }
  if (lower.includes("nonce")) {
    return "Phiên xác thực Google đã hết hạn. Vui lòng bấm đăng nhập Google lại một lần nữa.";
  }
  if (
    lower.includes("unacceptable audience") ||
    lower.includes("invalid id token") ||
    lower.includes("client_id")
  ) {
    return "Cấu hình Google Client ID chưa khớp giữa website và Supabase. Vui lòng liên hệ quản trị viên.";
  }
  return rawMessage || "Không thể xác thực tài khoản Google lúc này. Vui lòng thử lại.";
}
