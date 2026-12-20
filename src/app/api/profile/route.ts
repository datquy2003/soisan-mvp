import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { extractAuthProviders } from "@/lib/auth/account-status";
import { evaluatePlanExpiry, PLANS } from "@/lib/payments/vietqr";
import {
  sanitizePhoneNumber,
  sanitizeShopUrl,
  validateAvatarUrl,
} from "@/lib/profile/validation";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";

export async function GET() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase chưa được cấu hình." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng đăng nhập để xem thông tin tài khoản." },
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
      { ok: false, error: "Không tìm thấy hồ sơ người dùng." },
      { status: 404 }
    );
  }

  const authUser = authAdminLookup?.data?.user ?? user;
  const providers = extractAuthProviders({
    identities: authUser.identities,
    appMetadataProviders: authUser.app_metadata?.providers,
    appMetadataProvider: authUser.app_metadata?.provider,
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

  return NextResponse.json({
    ok: true,
    profile: {
      id: profileRow.id,
      email: profileRow.email,
      fullName: profileRow.full_name ?? profileRow.email.split("@")[0],
      avatarUrl: (profileRow.avatar_url as string | null | undefined) ?? oauthAvatar,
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

  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase chưa được cấu hình." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng đăng nhập lại để cập nhật hồ sơ." },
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
      { ok: false, error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  const fullName = String(body.fullName ?? "").trim();
  if (fullName.length < 2 || fullName.length > 80) {
    return NextResponse.json(
      { ok: false, error: "Tên shop / Tên hiển thị cần từ 2 đến 80 ký tự." },
      { status: 400 }
    );
  }

  const phoneCheck = sanitizePhoneNumber(body.phone);
  if (!phoneCheck.ok) {
    return NextResponse.json(
      { ok: false, error: phoneCheck.error },
      { status: 400 }
    );
  }

  const shopeeCheck = sanitizeShopUrl(body.shopeeUrl, "Link Shopee");
  if (!shopeeCheck.ok) {
    return NextResponse.json(
      { ok: false, error: shopeeCheck.error },
      { status: 400 }
    );
  }

  const tiktokCheck = sanitizeShopUrl(body.tiktokUrl, "Link TikTok Shop");
  if (!tiktokCheck.ok) {
    return NextResponse.json(
      { ok: false, error: tiktokCheck.error },
      { status: 400 }
    );
  }

  const avatarCheck = validateAvatarUrl(body.avatarUrl);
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
        error:
          "Tài khoản đang bị cấm sử dụng, không thể cập nhật thông tin hồ sơ.",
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

  if ("avatarUrl" in body) {
    updatePayload.avatar_url = avatarCheck.value;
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
            error:
              "Đã lưu Tên hiển thị, nhưng bạn cần chạy file Migration 006 trên Supabase SQL Editor để lưu Ảnh đại diện, SĐT và Link Shopee/TikTok Shop.",
          },
          { status: 503 }
        );
      }
    }
    console.error("[api/profile PATCH] update error:", updateErr.message);
    return NextResponse.json(
      { ok: false, error: "Không thể cập nhật hồ sơ lúc này. Vui lòng thử lại." },
      { status: 500 }
    );
  }

  // Keep Supabase auth user_metadata.full_name synced as well
  if (admin) {
    await admin.auth.admin
      .updateUserById(user.id, {
        user_metadata: {
          ...(user.user_metadata ?? {}),
          full_name: fullName,
        },
      })
      .catch(() => undefined);
  }

  const evalCloud = evaluatePlanExpiry({
    planTier: updated.plan_tier,
    role: updated.role ?? "user",
    planExpiresAt: updated.plan_expires_at ?? null,
  });

  return NextResponse.json({
    ok: true,
    profile: {
      id: updated.id,
      email: updated.email,
      fullName: updated.full_name ?? updated.email.split("@")[0],
      avatarUrl: (updated.avatar_url as string | null | undefined) ?? null,
      phone: (updated.phone as string | null | undefined) ?? "",
      shopeeUrl: (updated.shopee_url as string | null | undefined) ?? "",
      tiktokUrl: (updated.tiktok_url as string | null | undefined) ?? "",
      role: updated.role ?? "user",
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
}
