import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  classifyAccountAuthState,
  extractAuthProviders,
} from "@/lib/auth/account-status";
import {
  createBoundedRateLimiter,
  getTrustedClientIp,
  rejectCrossOriginRequest,
  validateAndNormalizeEmail,
} from "@/lib/security/request-guards";
import { getRequestLocale } from "@/lib/i18n/locale-manager";

// Bounded per-IP rate limit (max 15 checks per 60s) to deter abuse
const ipRateLimiter = createBoundedRateLimiter({
  maxRequests: 15,
  windowMs: 60_000,
});

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const locale = getRequestLocale(request);
  const isEn = locale === "en";
  const clientIp = getTrustedClientIp(request);

  if (!ipRateLimiter.check(clientIp)) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Too many attempts. Please wait 1 minute and try again."
          : "Bạn thao tác quá nhanh. Vui lòng đợi 1 phút rồi thử lại.",
      },
      { status: 429 }
    );
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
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

  let body: { email?: string };
  try {
    body = (await request.json()) as { email?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: isEn ? "Invalid request." : "Yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  const emailCheck = validateAndNormalizeEmail(body.email, locale);
  if (!emailCheck.ok) {
    return NextResponse.json(
      { ok: false, error: emailCheck.error },
      { status: 400 }
    );
  }

  // O(1) indexed lookup in profiles table with wildcard-escaped ILIKE + strict exact-match check
  const { data: matchedProfile, error: profErr } = await admin
    .from("profiles")
    .select("id, email, is_banned")
    .ilike("email", emailCheck.ilikePattern)
    .maybeSingle();

  if (profErr) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Unable to check account status right now."
          : "Không thể kiểm tra trạng thái tài khoản lúc này.",
      },
      { status: 500 }
    );
  }

  const profile =
    matchedProfile &&
    String(matchedProfile.email ?? "").trim().toLowerCase() === emailCheck.email
      ? matchedProfile
      : null;

  if (!profile) {
    return NextResponse.json({
      ok: true,
      status: classifyAccountAuthState({ exists: false }),
    });
  }

  // Fetch authoritative auth metadata (providers, email_confirmed_at, banned_until) in O(1)
  const { data: authLookup } = await admin.auth.admin.getUserById(profile.id);
  const authUser = authLookup?.user ?? null;

  const isAuthBanned = Boolean(
    authUser?.banned_until &&
      new Date(authUser.banned_until).getTime() > Date.now()
  );

  const providers = extractAuthProviders({
    identities: authUser?.identities,
    appMetadataProviders: authUser?.app_metadata?.providers,
    appMetadataProvider: authUser?.app_metadata?.provider,
    appMetadataHasPassword: authUser?.app_metadata?.has_password,
  });

  const status = classifyAccountAuthState({
    exists: true,
    isBanned: Boolean(profile.is_banned) || isAuthBanned,
    emailConfirmedAt: authUser?.email_confirmed_at ?? null,
    providers,
  });

  return NextResponse.json({
    ok: true,
    status,
  });
}
