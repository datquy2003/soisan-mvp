import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  buildPasswordEnabledAppMetadata,
  extractAuthProviders,
} from "@/lib/auth/account-status";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import {
  AUTH_FLASH_COOKIE,
  AUTH_FLASH_TTL_MS,
  buildGateCookieOptions,
  getAuthGateSecret,
  type PasswordResetGatePayload,
  PW_RESET_GATE_COOKIE,
  signGateToken,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

// Bounded in-memory replay set (fast-path alongside DB updated_at check)
const consumedResetJtis = new Set<string>();
const MAX_CONSUMED_JTIS = 500;

function recordConsumedJti(jti: string): void {
  if (consumedResetJtis.size >= MAX_CONSUMED_JTIS) {
    const first = consumedResetJtis.values().next().value;
    if (first) consumedResetJtis.delete(first);
  }
  consumedResetJtis.add(jti);
}

/**
 * Completes a single-use password reset strictly authenticated by the server-signed
 * `soisan_pw_reset_gate` HttpOnly cookie, then permanently invalidates the gate.
 */
export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const isEn = getRequestLocale(request) === "en";
  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";
  const secret = getAuthGateSecret();
  const admin = getSupabaseAdminClient();

  if (!secret || !admin) {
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

  const gateToken = request.cookies.get(PW_RESET_GATE_COOKIE)?.value;
  const gate = await verifyGateToken<PasswordResetGatePayload>({
    scope: PW_RESET_GATE_COOKIE,
    token: gateToken,
    secret,
  });

  if (!gate || !gate.uid || !gate.jti || consumedResetJtis.has(gate.jti)) {
    const expiredRes = NextResponse.json(
      {
        ok: false,
        code: "LINK_EXPIRED",
        error: isEn
          ? "This password reset link has expired or has already been used."
          : "Liên kết đặt lại mật khẩu đã hết hạn hoặc đã được sử dụng.",
      },
      { status: 401 }
    );
    expiredRes.cookies.set(
      PW_RESET_GATE_COOKIE,
      "",
      buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
    );
    return expiredRes;
  }

  let body: { password?: string; confirmPassword?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: isEn ? "Invalid request payload." : "Dữ liệu gửi lên không hợp lệ.",
      },
      { status: 400 }
    );
  }

  const password = String(body.password ?? "");
  const confirmPassword = String(body.confirmPassword ?? "");
  if (password.length < 6) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "New password must be at least 6 characters."
          : "Mật khẩu mới cần tối thiểu 6 ký tự.",
      },
      { status: 400 }
    );
  }
  if (password.length > 128) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "New password can be at most 128 characters."
          : "Mật khẩu mới tối đa 128 ký tự.",
      },
      { status: 400 }
    );
  }
  if (password !== confirmPassword) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Password confirmation does not match."
          : "Mật khẩu xác nhận không khớp.",
      },
      { status: 400 }
    );
  }

  // Stateless cross-instance replay guard: verify user exists, is not banned,
  // and auth record wasn't already updated AFTER this reset gate was minted.
  const [{ data: authLookup, error: lookupErr }, { data: profile }] =
    await Promise.all([
      admin.auth.admin.getUserById(gate.uid),
      admin
        .from("profiles")
        .select("is_banned")
        .eq("id", gate.uid)
        .maybeSingle(),
    ]);

  if (lookupErr || !authLookup?.user) {
    const res = NextResponse.json(
      {
        ok: false,
        code: "LINK_EXPIRED",
        error: isEn
          ? "Account no longer exists or this reset link has expired."
          : "Tài khoản không còn tồn tại hoặc liên kết đã hết hạn.",
      },
      { status: 401 }
    );
    res.cookies.set(
      PW_RESET_GATE_COOKIE,
      "",
      buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
    );
    return res;
  }

  if (profile?.is_banned) {
    const res = NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "This account is suspended and cannot reset its password."
          : "Tài khoản đang bị cấm sử dụng, không thể đặt lại mật khẩu.",
      },
      { status: 403 }
    );
    res.cookies.set(
      PW_RESET_GATE_COOKIE,
      "",
      buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
    );
    return res;
  }

  const updatedAtMs = authLookup.user.updated_at
    ? Date.parse(authLookup.user.updated_at)
    : 0;
  // Allow 3s tolerance for clock/Supabase verifyOtp write immediately preceding gate issuance
  if (Number.isFinite(updatedAtMs) && updatedAtMs > gate.iat + 3_000) {
    const res = NextResponse.json(
      {
        ok: false,
        code: "LINK_EXPIRED",
        error: isEn
          ? "This password reset link has already been used."
          : "Liên kết đặt lại mật khẩu này đã được sử dụng trước đó.",
      },
      { status: 401 }
    );
    res.cookies.set(
      PW_RESET_GATE_COOKIE,
      "",
      buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
    );
    return res;
  }

  const existingProviders = extractAuthProviders({
    identities: authLookup.user.identities,
    appMetadataProviders: authLookup.user.app_metadata?.providers,
    appMetadataProvider: authLookup.user.app_metadata?.provider,
    appMetadataHasPassword: authLookup.user.app_metadata?.has_password,
  });

  const { error: updateErr } = await admin.auth.admin.updateUserById(gate.uid, {
    password,
    app_metadata: buildPasswordEnabledAppMetadata(
      authLookup.user.app_metadata as Record<string, unknown> | undefined,
      existingProviders
    ),
  });

  if (updateErr) {
    console.error("[complete-password-reset] update error:", updateErr.message);
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Unable to update password right now. Please try again."
          : "Không thể cập nhật mật khẩu lúc này. Vui lòng thử lại.",
      },
      { status: 500 }
    );
  }

  recordConsumedJti(gate.jti);

  const flashToken = await signGateToken({
    scope: AUTH_FLASH_COOKIE,
    data: {
      kind: "password_reset_ok" as const,
      email: gate.email,
    },
    ttlMs: AUTH_FLASH_TTL_MS,
    secret,
  });

  const res = NextResponse.json({ ok: true });
  // Permanently delete the single-use reset gate cookie
  res.cookies.set(
    PW_RESET_GATE_COOKIE,
    "",
    buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
  );
  res.cookies.set(
    AUTH_FLASH_COOKIE,
    flashToken,
    buildGateCookieOptions({
      isSecure,
      maxAgeSeconds: Math.floor(AUTH_FLASH_TTL_MS / 1000),
    })
  );
  return res;
}
