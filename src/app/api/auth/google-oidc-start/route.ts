import { NextResponse, type NextRequest } from "next/server";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import {
  buildGateCookieOptions,
  generateRandomJti,
  getAuthGateSecret,
  GOOGLE_OIDC_GATE_COOKIE,
  GOOGLE_OIDC_GATE_TTL_MS,
  type GoogleOidcGatePayload,
  signGateToken,
} from "@/lib/security/auth-gates";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

/**
 * Mints a short-lived, server-signed HttpOnly gate cookie right before redirecting
 * a Guest to Google OIDC so Edge Middleware and `/auth/google-callback` can distinguish
 * a legitimate Google OAuth return (`#id_token=...`) from direct URL visits.
 */
export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const secret = getAuthGateSecret();
  if (!secret) {
    const isEn = getRequestLocale(request) === "en";
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Sign-in security key is not configured."
          : "Chưa cấu hình khóa bảo mật đăng nhập.",
      },
      { status: 503 }
    );
  }

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";

  const token = await signGateToken<GoogleOidcGatePayload>({
    scope: GOOGLE_OIDC_GATE_COOKIE,
    data: { jti: generateRandomJti() },
    ttlMs: GOOGLE_OIDC_GATE_TTL_MS,
    secret,
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(
    GOOGLE_OIDC_GATE_COOKIE,
    token,
    buildGateCookieOptions({
      isSecure,
      maxAgeSeconds: Math.floor(GOOGLE_OIDC_GATE_TTL_MS / 1000),
    })
  );
  return res;
}

/**
 * Consumes / invalidates the Google OIDC callback gate cookie once `/auth/google-callback`
 * has started processing so subsequent direct URL visits or reloads are blocked immediately.
 */
export async function DELETE(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";

  const res = NextResponse.json({ ok: true });
  res.cookies.set(
    GOOGLE_OIDC_GATE_COOKIE,
    "",
    buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
  );
  return res;
}
