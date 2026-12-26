import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createStatelessSupabaseAnonClient } from "@/lib/supabase/stateless";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import {
  buildGateCookieOptions,
  generateRandomJti,
  getAuthGateSecret,
  HEADER_SNAPSHOT_COOKIE,
  LINK_EXPIRED_GATE_COOKIE,
  LINK_EXPIRED_GATE_TTL_MS,
  PENDING_RECOVERY_COOKIE,
  type PendingRecoveryPayload,
  PW_RESET_GATE_COOKIE,
  PW_RESET_GATE_TTL_MS,
  signGateToken,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

/**
 * Item 12B confirmation endpoint:
 * User was signed in as Account A, clicked a password-reset email link, and explicitly
 * confirmed "Đăng xuất A & đặt lại mật khẩu".
 * 1) Signs out Account A and clears all session cookies.
 * 2) Consumes the 1-time recovery token_hash via stateless verifyOtp.
 * 3) Mints single-use `soisan_pw_reset_gate` (or `soisan_link_expired_gate` if expired).
 */
export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";
  const secret = getAuthGateSecret();
  const stateless = createStatelessSupabaseAnonClient();
  const admin = getSupabaseAdminClient();

  if (!secret || !stateless) {
    const isEn = getRequestLocale(request) === "en";
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Authentication service is not fully configured."
          : "Hệ thống xác thực chưa được cấu hình đầy đủ.",
      },
      { status: 503 }
    );
  }

  const pendingToken = request.cookies.get(PENDING_RECOVERY_COOKIE)?.value;
  const pending = await verifyGateToken<PendingRecoveryPayload>({
    scope: PENDING_RECOVERY_COOKIE,
    token: pendingToken,
    secret,
  });

  if (!pending || !pending.tokenHash) {
    const expiredToken = await signGateToken({
      scope: LINK_EXPIRED_GATE_COOKIE,
      data: { kind: "recovery" as const },
      ttlMs: LINK_EXPIRED_GATE_TTL_MS,
      secret,
    });
    const res = NextResponse.json({ ok: true, redirectTo: "/link-expired" });
    res.cookies.set(
      PENDING_RECOVERY_COOKIE,
      "",
      buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
    );
    res.cookies.set(
      LINK_EXPIRED_GATE_COOKIE,
      expiredToken,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(LINK_EXPIRED_GATE_TTL_MS / 1000),
      })
    );
    return res;
  }

  // 1. Sign out current Account A cleanly
  const sessionClient = await getSupabaseServerClient();
  if (sessionClient) {
    await sessionClient.auth.signOut().catch(() => undefined);
  }

  const clearOldSessionCookies = (res: NextResponse) => {
    const expiredOpts = {
      path: "/",
      maxAge: 0,
      sameSite: "lax" as const,
      secure: isSecure,
    };
    res.cookies.set(BAN_CHECK_COOKIE, "", { ...expiredOpts, httpOnly: true });
    res.cookies.set(HEADER_SNAPSHOT_COOKIE, "", { ...expiredOpts, httpOnly: true });
    res.cookies.set(PENDING_RECOVERY_COOKIE, "", { ...expiredOpts, httpOnly: true });
    res.cookies.set(FRESH_AUTH_COOKIE_NAME, "", expiredOpts);
    for (const c of request.cookies.getAll()) {
      if (c.name.startsWith("sb-")) {
        res.cookies.set(c.name, "", expiredOpts);
      }
    }
  };

  // 2. Verify recovery OTP strictly 1-time via stateless client (no sb-* login cookies)
  const { data, error } = await stateless.auth.verifyOtp({
    token_hash: pending.tokenHash,
    type: "recovery",
  });

  if (error || !data?.user) {
    const expiredToken = await signGateToken({
      scope: LINK_EXPIRED_GATE_COOKIE,
      data: { kind: "recovery" as const },
      ttlMs: LINK_EXPIRED_GATE_TTL_MS,
      secret,
    });
    const res = NextResponse.json({ ok: true, redirectTo: "/link-expired" });
    clearOldSessionCookies(res);
    res.cookies.set(
      LINK_EXPIRED_GATE_COOKIE,
      expiredToken,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(LINK_EXPIRED_GATE_TTL_MS / 1000),
      })
    );
    return res;
  }

  if (admin) {
    const { data: targetProfile } = await admin
      .from("profiles")
      .select("is_banned")
      .eq("id", data.user.id)
      .maybeSingle();
    if (targetProfile?.is_banned) {
      const res = NextResponse.json({
        ok: true,
        redirectTo: "/login?error=account_banned",
      });
      clearOldSessionCookies(res);
      return res;
    }
  }

  const resetGateToken = await signGateToken({
    scope: PW_RESET_GATE_COOKIE,
    data: {
      uid: data.user.id,
      email: data.user.email ?? "",
      jti: generateRandomJti(),
    },
    ttlMs: PW_RESET_GATE_TTL_MS,
    secret,
  });

  const res = NextResponse.json({ ok: true, redirectTo: "/reset-password" });
  clearOldSessionCookies(res);
  res.cookies.set(
    PW_RESET_GATE_COOKIE,
    resetGateToken,
    buildGateCookieOptions({
      isSecure,
      maxAgeSeconds: Math.floor(PW_RESET_GATE_TTL_MS / 1000),
    })
  );
  return res;
}
