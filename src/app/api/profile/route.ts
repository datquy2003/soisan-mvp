import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { extractAuthProviders } from "@/lib/auth/account-status";
import { evaluatePlanExpiry, PLANS } from "@/lib/payments/vietqr";
import {
  resolveEffectiveAvatarUrl,
  sanitizePhoneNumber,
  sanitizeShopUrl,
  validateAvatarUrl,
} from "@/lib/profile/validation";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import {
  buildGateCookieOptions,
  compactHttpsAvatarForHeader,
  getAuthGateSecret,
  HEADER_SNAPSHOT_COOKIE,
  HEADER_SNAPSHOT_TTL_MS,
  type HeaderSnapshotPayload,
  signGateToken,
} from "@/lib/security/auth-gates";
import { getRequestLocale } from "@/lib/i18n/locale-manager";
import type { UserRole } from "@/lib/db/types";

export async function GET(request: Request) {
  const isEn = getRequestLocale(request) === "en";
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Supabase is not configured."
          : "Supabase chưa được cấu hình.",
      },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Please sign in to view your account details."
          : "Vui lòng đăng nhập để xem thông tin tài khoản.",
      },
      { status: 401 }
    );
  }

  const admin = getSupabaseAdminClient();
  const db = admin ?? supabase;

  const [{ data: profileRow, error: profErr }, authAdminLookup] =
    await Promise.all([
      db.from("profiles").select("*").eq("id", user.id).single(),
      admin
        ? admin.auth.admin.getUserById(user.id)
        : Promise.resolve({ data: { user } }),
    ]);

  if (profErr || !profileRow) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "User profile not found."
          : "Không tìm thấy hồ sơ người dùng.",
      },
      { status: 404 }
    );
  }

  const authUser = authAdminLookup?.data?.user ?? user;
  const providers = extractAuthProviders({
    identities: authUser.identities,
    appMetadataProviders: authUser.app_metadata?.providers,
    appMetadataProvider: authUser.app_metadata?.provider,
    appMetadataHasPassword: authUser.app_metadata?.has_password,
  });

  const evalCloud = evaluatePlanExpiry({
    planTier: profileRow.plan_tier,
    role: profileRow.role ?? "user",
    planExpiresAt: profileRow.plan_expires_at ?? null,
  });

  const oauthAvatar =
    (authUser.user_metadata?.avatar_url as string | undefined) ??
    (authUser.user_metadata?.picture as string | undefined) ??
    null;
  const avatarRemovedFlag = Boolean(authUser.user_metadata?.avatar_removed);

  return NextResponse.json({
    ok: true,
    profile: {
      id: profileRow.id,
      email: profileRow.email,
      fullName: profileRow.full_name ?? profileRow.email.split("@")[0],
      avatarUrl: resolveEffectiveAvatarUrl({
        profileAvatarUrl: profileRow.avatar_url as string | null | undefined,
        oauthAvatarUrl: oauthAvatar,
        avatarRemovedFlag,
      }),
      phone: (profileRow.phone as string | null | undefined) ?? "",
      shopeeUrl: (profileRow.shopee_url as string | null | undefined) ?? "",
      tiktokUrl: (profileRow.tiktok_url as string | null | undefined) ?? "",
      role: profileRow.role ?? "user",
      isBanned: Boolean(profileRow.is_banned),
      planTier: evalCloud.effectiveTier,
      monthlyOrderLimit:
        evalCloud.effectiveTier === "free"
          ? PLANS.free.monthlyOrderLimit
          : (profileRow.monthly_order_limit ??
            PLANS[evalCloud.effectiveTier].monthlyOrderLimit),
      agencyBrandName: profileRow.agency_brand_name ?? "",
      planStartedAt:
        evalCloud.effectiveTier === "free"
          ? null
          : (profileRow.plan_started_at ?? null),
      planExpiresAt:
        evalCloud.effectiveTier === "free"
          ? null
          : (profileRow.plan_expires_at ?? null),
      hasUsedFirstMonthPromo: Boolean(profileRow.has_used_first_month_promo),
      createdAt: profileRow.created_at,
    },
    authMeta: {
      isEmailVerified: Boolean(authUser.email_confirmed_at),
      providers,
      hasPassword: providers.includes("email"),
    },
  });
}

export async function PATCH(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const locale = getRequestLocale(request);
  const isEn = locale === "en";
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Supabase is not configured."
          : "Supabase chưa được cấu hình.",
      },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Please sign in again to update your profile."
          : "Vui lòng đăng nhập lại để cập nhật hồ sơ.",
      },
      { status: 401 }
    );
  }

  let body: {
    fullName?: string;
    phone?: string;
    shopeeUrl?: string;
    tiktokUrl?: string;
    avatarUrl?: string | null;
  };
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

  const fullName = String(body.fullName ?? "").trim();
  if (fullName.length < 2 || fullName.length > 80) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Shop / Display name must be between 2 and 80 characters."
          : "Tên shop / Tên hiển thị cần từ 2 đến 80 ký tự.",
      },
      { status: 400 }
    );
  }

  const phoneCheck = sanitizePhoneNumber(body.phone, locale);
  if (!phoneCheck.ok) {
    return NextResponse.json(
      { ok: false, error: phoneCheck.error },
      { status: 400 }
    );
  }

  const shopeeCheck = sanitizeShopUrl(
    body.shopeeUrl,
    isEn ? "Shopee URL" : "Link Shopee",
    locale
  );
  if (!shopeeCheck.ok) {
    return NextResponse.json(
      { ok: false, error: shopeeCheck.error },
      { status: 400 }
    );
  }

  const tiktokCheck = sanitizeShopUrl(
    body.tiktokUrl,
    isEn ? "TikTok Shop URL" : "Link TikTok Shop",
    locale
  );
  if (!tiktokCheck.ok) {
    return NextResponse.json(
      { ok: false, error: tiktokCheck.error },
      { status: 400 }
    );
  }

  const avatarCheck = validateAvatarUrl(body.avatarUrl, locale);
  if (!avatarCheck.ok) {
    return NextResponse.json(
      { ok: false, error: avatarCheck.error },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const db = admin ?? supabase;

  const { data: currentProf } = await db
    .from("profiles")
    .select("is_banned")
    .eq("id", user.id)
    .single();

  if (currentProf?.is_banned) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "This account is suspended and cannot update profile information."
          : "Tài khoản đang bị cấm sử dụng, không thể cập nhật thông tin hồ sơ.",
      },
      { status: 403 }
    );
  }

  const updatePayload: Record<string, string | null> = {
    full_name: fullName,
    phone: phoneCheck.value || null,
    shopee_url: shopeeCheck.value || null,
    tiktok_url: tiktokCheck.value || null,
  };

  const isExplicitAvatarRemoval =
    "avatarUrl" in body && avatarCheck.value === null;

  if ("avatarUrl" in body) {
    // Store "" sentinel when user explicitly deletes avatar so Google OAuth metadata
    // can never resurrect the deleted photo after reload or re-login.
    updatePayload.avatar_url = isExplicitAvatarRemoval ? "" : avatarCheck.value;
  }

  const { data: updated, error: updateErr } = await db
    .from("profiles")
    .update(updatePayload)
    .eq("id", user.id)
    .select("*")
    .single();

  if (updateErr) {
    const lower = updateErr.message.toLowerCase();
    if (
      lower.includes("avatar_url") ||
      lower.includes("shopee_url") ||
      lower.includes("tiktok_url") ||
      lower.includes("phone")
    ) {
      // Fallback: still allow saving full_name even if migration 006 hasn't been executed yet
      const { error: nameOnlyErr } = await db
        .from("profiles")
        .update({ full_name: fullName })
        .eq("id", user.id);

      if (!nameOnlyErr) {
        return NextResponse.json(
          {
            ok: false,
            error: isEn
              ? "Display name saved, but Migration 006 needs to be applied on Supabase SQL Editor to store avatar, phone, and Shopee/TikTok URLs."
              : "Đã lưu Tên hiển thị, nhưng bạn cần chạy file Migration 006 trên Supabase SQL Editor để lưu Ảnh đại diện, SĐT và Link Shopee/TikTok Shop.",
          },
          { status: 503 }
        );
      }
    }
    console.error("[api/profile PATCH] update error:", updateErr.message);
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Unable to update profile right now. Please try again."
          : "Không thể cập nhật hồ sơ lúc này. Vui lòng thử lại.",
      },
      { status: 500 }
    );
  }

  // Keep Supabase auth user_metadata synced (full_name + explicit avatar deletion flag)
  if (admin) {
    const nextMeta: Record<string, unknown> = {
      ...(user.user_metadata ?? {}),
      full_name: fullName,
    };
    if ("avatarUrl" in body) {
      if (isExplicitAvatarRemoval) {
        nextMeta.avatar_url = null;
        nextMeta.picture = null;
        nextMeta.avatar_removed = true;
      } else {
        nextMeta.avatar_removed = false;
      }
    }
    await admin.auth.admin
      .updateUserById(user.id, {
        user_metadata: nextMeta,
      })
      .catch(() => undefined);
  }

  const evalCloud = evaluatePlanExpiry({
    planTier: updated.plan_tier,
    role: updated.role ?? "user",
    planExpiresAt: updated.plan_expires_at ?? null,
  });

  const resolvedAvatarUrl = resolveEffectiveAvatarUrl({
    profileAvatarUrl: updated.avatar_url as string | null | undefined,
    oauthAvatarUrl: null,
    avatarRemovedFlag: isExplicitAvatarRemoval,
  });

  const resolvedFullName = updated.full_name ?? updated.email.split("@")[0];
  const resolvedRole: UserRole =
    updated.role === "superadmin" ? "superadmin" : "user";

  const response = NextResponse.json({
    ok: true,
    profile: {
      id: updated.id,
      email: updated.email,
      fullName: resolvedFullName,
      avatarUrl: resolvedAvatarUrl,
      phone: (updated.phone as string | null | undefined) ?? "",
      shopeeUrl: (updated.shopee_url as string | null | undefined) ?? "",
      tiktokUrl: (updated.tiktok_url as string | null | undefined) ?? "",
      role: resolvedRole,
      isBanned: Boolean(updated.is_banned),
      planTier: evalCloud.effectiveTier,
      monthlyOrderLimit:
        evalCloud.effectiveTier === "free"
          ? PLANS.free.monthlyOrderLimit
          : (updated.monthly_order_limit ??
            PLANS[evalCloud.effectiveTier].monthlyOrderLimit),
      agencyBrandName: updated.agency_brand_name ?? "",
      planStartedAt:
        evalCloud.effectiveTier === "free"
          ? null
          : (updated.plan_started_at ?? null),
      planExpiresAt:
        evalCloud.effectiveTier === "free"
          ? null
          : (updated.plan_expires_at ?? null),
      hasUsedFirstMonthPromo: Boolean(updated.has_used_first_month_promo),
      createdAt: updated.created_at,
    },
  });

  // Immediately refresh the signed SSR header cookie so next F5 reflects the new name / deleted avatar!
  const secret = getAuthGateSecret();
  if (secret) {
    const hdrPayload: HeaderSnapshotPayload = {
      uid: updated.id,
      n: String(resolvedFullName).slice(0, 80),
      e: String(updated.email).slice(0, 120),
      t: evalCloud.effectiveTier,
      r: resolvedRole,
      a: compactHttpsAvatarForHeader(resolvedAvatarUrl),
    };
    const signedHdr = await signGateToken({
      scope: HEADER_SNAPSHOT_COOKIE,
      data: hdrPayload,
      ttlMs: HEADER_SNAPSHOT_TTL_MS,
      secret,
    });
    const isSecure =
      request.url.startsWith("https://") ||
      process.env.NODE_ENV === "production";
    response.cookies.set(
      HEADER_SNAPSHOT_COOKIE,
      signedHdr,
      buildGateCookieOptions({
        isSecure,
        maxAgeSeconds: Math.floor(HEADER_SNAPSHOT_TTL_MS / 1000),
      })
    );
  }

  return response;
}
