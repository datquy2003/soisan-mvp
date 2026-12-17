import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { resolveTrustedAppOrigin } from "@/lib/security/url-safety";
import {
  createBoundedRateLimiter,
  getTrustedClientIp,
  rejectCrossOriginRequest,
  validateAndNormalizeEmail,
} from "@/lib/security/request-guards";

// Bounded per-IP rate limit (max 8 checks per 60s) to deter abuse
const ipRateLimiter = createBoundedRateLimiter({
  maxRequests: 8,
  windowMs: 60_000,
});

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const clientIp = getTrustedClientIp(request);

  if (!ipRateLimiter.check(clientIp)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Bạn thao tác quá nhanh. Vui lòng đợi 1 phút rồi thử lại.",
      },
      { status: 429 }
    );
  }

  const admin = getSupabaseAdminClient();
  const supabase = await getSupabaseServerClient();

  if (!admin || !supabase) {
    return NextResponse.json(
      { ok: false, error: "Hệ thống xác thực chưa được cấu hình đầy đủ." },
      { status: 503 }
    );
  }

  let body: { email?: string };
  try {
    body = (await request.json()) as { email?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  const emailCheck = validateAndNormalizeEmail(body.email);
  if (!emailCheck.ok) {
    return NextResponse.json(
      { ok: false, error: emailCheck.error },
      { status: 400 }
    );
  }

  // 1. Check if account exists in profiles (wildcard-escaped ILIKE + strict exact-match verification)
  let profile: { id: string; email: string; is_banned?: boolean } | null = null;
  const { data: fullProfile, error: lookupErr } = await admin
    .from("profiles")
    .select("id, email, is_banned")
    .ilike("email", emailCheck.ilikePattern)
    .maybeSingle();

  if (lookupErr && lookupErr.message.includes("is_banned")) {
    const { data: fallbackProfile, error: fallbackErr } = await admin
      .from("profiles")
      .select("id, email")
      .ilike("email", emailCheck.ilikePattern)
      .maybeSingle();
    if (fallbackErr) {
      return NextResponse.json(
        { ok: false, error: "Không thể kiểm tra tài khoản lúc này. Vui lòng thử lại." },
        { status: 500 }
      );
    }
    profile = fallbackProfile;
  } else if (lookupErr) {
    return NextResponse.json(
      { ok: false, error: "Không thể kiểm tra tài khoản lúc này. Vui lòng thử lại." },
      { status: 500 }
    );
  } else {
    profile = fullProfile;
  }

  if (
    profile &&
    String(profile.email ?? "").trim().toLowerCase() !== emailCheck.email
  ) {
    profile = null;
  }

  if (!profile) {
    return NextResponse.json(
      {
        ok: false,
        code: "USER_NOT_FOUND",
        error:
          "Tài khoản chưa tồn tại trên hệ thống. Vui lòng kiểm tra lại email hoặc chuyển sang Đăng ký mới.",
      },
      { status: 404 }
    );
  }

  // 2. Check if account is banned
  if (profile.is_banned) {
    return NextResponse.json(
      {
        ok: false,
        code: "USER_BANNED",
        error:
          "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ.",
      },
      { status: 403 }
    );
  }

  // 3. Account exists & is active -> send password reset link using strictly trusted server origin
  const origin = resolveTrustedAppOrigin(
    request.url,
    process.env.NEXT_PUBLIC_SITE_URL
  );

  const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
    profile.email,
    {
      redirectTo: `${origin}/auth/callback?next=/reset-password`,
    }
  );

  if (resetErr) {
    console.error("[forgot-password] resetPasswordForEmail failed:", resetErr.message);
    return NextResponse.json(
      {
        ok: false,
        error:
          "Không thể gửi email đặt lại mật khẩu lúc này. Vui lòng thử lại sau ít phút.",
      },
      { status: 400 }
    );
  }

  return NextResponse.json({ ok: true });
}
