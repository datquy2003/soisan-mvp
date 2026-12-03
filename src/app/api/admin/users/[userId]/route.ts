import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { addExactMonths, BILLING_CYCLES, PLANS } from "@/lib/payments/vietqr";
import type { BillingCycleMonths, PlanTier, UserRole } from "@/lib/db/types";

interface AdminUpdateUserPayload {
  planTier?: PlanTier;
  billingMonths?: BillingCycleMonths;
  testExpireMinutes?: number;
  resetFirstMonthPromo?: boolean;
  isBanned?: boolean;
  role?: UserRole;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { userId } = await context.params;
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
        { ok: false, error: "Không thể tự khóa hoặc hạ quyền tài khoản Superadmin của chính bạn." },
        { status: 400 }
      );
    }
  }

  const updateFields: Record<string, unknown> = {};

  if (body.planTier && ["free", "pro", "agency"].includes(body.planTier)) {
    updateFields.plan_tier = body.planTier;
    updateFields.monthly_order_limit = PLANS[body.planTier].monthlyOrderLimit;

    if (body.planTier === "free") {
      updateFields.plan_started_at = null;
      updateFields.plan_expires_at = null;
    } else if (
      typeof body.testExpireMinutes === "number" &&
      body.testExpireMinutes > 0
    ) {
      const now = new Date();
      updateFields.plan_started_at = now.toISOString();
      updateFields.plan_expires_at = new Date(
        now.getTime() + body.testExpireMinutes * 60 * 1000
      ).toISOString();
      updateFields.has_used_first_month_promo = true;
    } else {
      const months: BillingCycleMonths =
        body.billingMonths && BILLING_CYCLES.includes(body.billingMonths)
          ? body.billingMonths
          : 1;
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
    // Also ban/unban at Supabase Auth layer so existing sessions cannot refresh tokens
    const { error: authBanErr } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: body.isBanned ? "876000h" : "none",
    });
    if (authBanErr) {
      return NextResponse.json(
        { ok: false, error: `Lỗi cập nhật trạng thái Auth: ${authBanErr.message}` },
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

  const { data, error } = await admin
    .from("profiles")
    .update(updateFields)
    .eq("id", userId)
    .select()
    .single();

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, profile: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { userId } = await context.params;
  const { admin, currentUserId } = guard;

  if (userId === currentUserId) {
    return NextResponse.json(
      { ok: false, error: "Không thể tự xóa tài khoản Superadmin đang đăng nhập." },
      { status: 400 }
    );
  }

  // Deleting from auth.users cascades cleanly to profiles, shops, sku_costs, audit_sessions, reconciled_orders, subscriptions
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    return NextResponse.json(
      { ok: false, error: `Không thể xóa người dùng: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, deletedUserId: userId });
}
