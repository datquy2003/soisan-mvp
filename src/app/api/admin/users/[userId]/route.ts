import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import {
  addExactMonths,
  BILLING_CYCLES,
  evaluatePlanExpiry,
  PLANS,
} from "@/lib/payments/vietqr";
import { syncUserPlanLocksInDb } from "@/lib/db/server-plan-locks";
import { isValidUuid } from "@/lib/security/url-safety";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import type { BillingCycleMonths, PlanTier, UserRole } from "@/lib/db/types";

const MAX_TEST_EXPIRE_MINUTES = 10_080; // Max 7 days for QA expiry tests
const MAX_TEST_EXPIRE_SECONDS = MAX_TEST_EXPIRE_MINUTES * 60; // Max 7 days in seconds

interface AdminUpdateUserPayload {
  planTier?: PlanTier;
  billingMonths?: BillingCycleMonths | number | string;
  testExpireMinutes?: number;
  testExpireSeconds?: number;
  resetFirstMonthPromo?: boolean;
  isBanned?: boolean;
  role?: UserRole;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { userId } = await context.params;
  if (!isValidUuid(userId)) {
    return NextResponse.json(
      { ok: false, error: "Mã người dùng không hợp lệ." },
      { status: 400 }
    );
  }
  const { admin, currentUserId } = guard;

  let body: AdminUpdateUserPayload;
  try {
    body = (await request.json()) as AdminUpdateUserPayload;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 }
    );
  }

  if (userId === currentUserId) {
    if (body.isBanned === true || body.role === "user") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Không thể tự khóa hoặc hạ quyền tài khoản Superadmin của chính bạn.",
        },
        { status: 400 }
      );
    }
  }

  const updateFields: Record<string, unknown> = {};
  let grantedMonths: number | null = null;
  let shouldExpireOldSubs = false;

  if (body.planTier && ["free", "pro", "agency"].includes(body.planTier)) {
    updateFields.plan_tier = body.planTier;
    updateFields.monthly_order_limit = PLANS[body.planTier].monthlyOrderLimit;
    shouldExpireOldSubs = true;

    if (body.planTier === "free") {
      updateFields.plan_started_at = null;
      updateFields.plan_expires_at = null;
    } else if (body.testExpireSeconds !== undefined) {
      if (
        typeof body.testExpireSeconds !== "number" ||
        !Number.isFinite(body.testExpireSeconds) ||
        body.testExpireSeconds < 1 ||
        body.testExpireSeconds > MAX_TEST_EXPIRE_SECONDS
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Thời gian test hết hạn theo giây phải nằm trong khoảng 1 đến ${MAX_TEST_EXPIRE_SECONDS} giây.`,
          },
          { status: 400 }
        );
      }
      const now = new Date();
      updateFields.plan_started_at = now.toISOString();
      updateFields.plan_expires_at = new Date(
        now.getTime() + Math.round(body.testExpireSeconds * 1_000)
      ).toISOString();
      updateFields.has_used_first_month_promo = true;
    } else if (body.testExpireMinutes !== undefined) {
      if (
        typeof body.testExpireMinutes !== "number" ||
        !Number.isFinite(body.testExpireMinutes) ||
        body.testExpireMinutes <= 0 ||
        body.testExpireMinutes > MAX_TEST_EXPIRE_MINUTES
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Thời gian test hết hạn phải nằm trong khoảng 1 đến ${MAX_TEST_EXPIRE_MINUTES} phút.`,
          },
          { status: 400 }
        );
      }
      const now = new Date();
      updateFields.plan_started_at = now.toISOString();
      updateFields.plan_expires_at = new Date(
        now.getTime() + body.testExpireMinutes * 60 * 1000
      ).toISOString();
      updateFields.has_used_first_month_promo = true;
    } else {
      const parsedMonths = Number(body.billingMonths) as BillingCycleMonths;
      if (
        body.billingMonths !== undefined &&
        !BILLING_CYCLES.includes(parsedMonths)
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: "Chu kỳ cấp gói thủ công phải là 1, 3, 6 hoặc 12 tháng.",
          },
          { status: 400 }
        );
      }
      const months: BillingCycleMonths = BILLING_CYCLES.includes(parsedMonths)
        ? parsedMonths
        : 1;
      grantedMonths = months;
      const now = new Date();
      updateFields.plan_started_at = now.toISOString();
      updateFields.plan_expires_at = addExactMonths(now, months).toISOString();
      updateFields.has_used_first_month_promo = true;
    }
  }

  if (typeof body.resetFirstMonthPromo === "boolean") {
    updateFields.has_used_first_month_promo = !body.resetFirstMonthPromo;
  }

  if (typeof body.isBanned === "boolean") {
    updateFields.is_banned = body.isBanned;
    // Ban/unban at Supabase Auth layer so existing sessions cannot refresh tokens
    const { error: authBanErr } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: body.isBanned ? "876000h" : "none",
    });
    if (authBanErr) {
      console.error("[api/admin/users PATCH] auth ban error:", authBanErr.message);
      return NextResponse.json(
        {
          ok: false,
          error: "Lỗi cập nhật trạng thái khóa tài khoản. Vui lòng thử lại.",
        },
        { status: 500 }
      );
    }
  }

  if (body.role && ["user", "superadmin"].includes(body.role)) {
    updateFields.role = body.role;
  }

  if (Object.keys(updateFields).length === 0) {
    return NextResponse.json(
      { ok: false, error: "Không có trường hợp lệ nào cần cập nhật." },
      { status: 400 }
    );
  }

  // Snapshot previous tier/role before updating so we know whether this Admin edit is an upgrade/grant vs downgrade
  const needsLockReconcile =
    body.planTier !== undefined ||
    body.role !== undefined ||
    body.isBanned !== undefined;

  let prevEffectiveTier: PlanTier = "free";
  let prevRole: UserRole = "user";
  if (needsLockReconcile) {
    const { data: prevProf } = await admin
      .from("profiles")
      .select("plan_tier, role, plan_expires_at")
      .eq("id", userId)
      .maybeSingle();

    if (prevProf) {
      prevRole = (prevProf.role as UserRole | undefined) ?? "user";
      prevEffectiveTier = evaluatePlanExpiry({
        planTier: (prevProf.plan_tier as PlanTier | undefined) ?? "free",
        role: prevRole,
        planExpiresAt: prevProf.plan_expires_at,
      }).effectiveTier;
    }
  }

  const { data, error } = await admin
    .from("profiles")
    .update(updateFields)
    .eq("id", userId)
    .select()
    .maybeSingle();

  if (error) {
    console.error("[api/admin/users PATCH] update error:", error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể cập nhật tài khoản người dùng lúc này." },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json(
      { ok: false, error: "Không tìm thấy tài khoản người dùng cần cập nhật." },
      { status: 404 }
    );
  }

  // Keep subscriptions table in sync when Admin overrides plan manually:
  // cancel unpaid pending QR invoices and mark old superseded active subscriptions as expired
  // (historical paid amount_vnd stays intact for revenue reporting).
  if (shouldExpireOldSubs) {
    await Promise.all([
      admin
        .from("subscriptions")
        .update({ status: "cancelled" })
        .eq("user_id", userId)
        .eq("status", "pending"),
      admin
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("user_id", userId)
        .eq("status", "active"),
    ]);
  }

  if (needsLockReconcile) {
    const nextRole = (data.role as UserRole | undefined) ?? "user";
    const nextTier = (data.plan_tier as PlanTier | undefined) ?? "free";
    const nextEffective = evaluatePlanExpiry({
      planTier: nextTier,
      role: nextRole,
      planExpiresAt: data.plan_expires_at,
    }).effectiveTier;

    // Allow unlocking preserved data ONLY when granting Superadmin or granting/extending an active paid tier
    // whose rank is >= the user's previous effective tier (never promote on downgrade/ban/free!).
    const allowUnlock =
      !data.is_banned &&
      (nextRole === "superadmin" ||
        (prevRole !== "superadmin" &&
          (nextEffective === "pro" || nextEffective === "agency") &&
          PLANS[nextEffective].rank >= PLANS[prevEffectiveTier].rank));

    await syncUserPlanLocksInDb(admin, userId, allowUnlock);
  }

  return NextResponse.json({ ok: true, profile: data, grantedMonths });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { userId } = await context.params;
  if (!isValidUuid(userId)) {
    return NextResponse.json(
      { ok: false, error: "Mã người dùng cần xóa không hợp lệ." },
      { status: 400 }
    );
  }
  const { admin, currentUserId } = guard;

  if (userId === currentUserId) {
    return NextResponse.json(
      {
        ok: false,
        error: "Không thể tự xóa tài khoản Superadmin đang đăng nhập.",
      },
      { status: 400 }
    );
  }

  // HARD-delete from auth.users (shouldSoftDelete = false) which revokes auth.sessions
  // and cascades cleanly to profiles, shops, sku_costs, audit_sessions, reconciled_orders,
  // subscriptions, and support_reports — freeing the registered email completely.
  const { error } = await admin.auth.admin.deleteUser(userId, false);
  if (error) {
    console.error("[api/admin/users DELETE] deleteUser error:", error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể xóa tài khoản người dùng lúc này." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, deletedUserId: userId });
}
