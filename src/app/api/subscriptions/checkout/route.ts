import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  BILLING_CYCLES,
  calculateCyclePrice,
  evaluatePlanExpiry,
  generatePaymentRef,
  PLANS,
} from "@/lib/payments/vietqr";
import type {
  BillingCycleMonths,
  PaidPlanCode,
  PlanTier,
} from "@/lib/db/types";

async function checkFirstMonthEligibility(
  admin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  userId: string
): Promise<{
  eligible: boolean;
  currentEffectiveTier: PlanTier;
  isBanned: boolean;
}> {
  const [profileRes, pastSubsRes] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "plan_tier, role, is_banned, plan_expires_at, has_used_first_month_promo"
      )
      .eq("id", userId)
      .single(),
    admin
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", ["active", "expired"]),
  ]);

  const prof = profileRes.data;
  const pastCount = pastSubsRes.count ?? 0;
  const hasUsedFlag = Boolean(prof?.has_used_first_month_promo);

  const evalState = evaluatePlanExpiry({
    planTier: (prof?.plan_tier as PlanTier | undefined) ?? "free",
    role: (prof?.role as "user" | "superadmin" | undefined) ?? "user",
    planExpiresAt: prof?.plan_expires_at,
  });

  return {
    eligible: !hasUsedFlag && pastCount === 0,
    currentEffectiveTier: evalState.effectiveTier,
    isBanned: Boolean(prof?.is_banned),
  };
}

export async function GET() {
  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      eligibleForFirstMonthPromo: true,
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({
      ok: true,
      authenticated: false,
      eligibleForFirstMonthPromo: true,
    });
  }

  const check = await checkFirstMonthEligibility(admin, user.id);
  return NextResponse.json({
    ok: true,
    authenticated: true,
    eligibleForFirstMonthPromo: check.eligible,
    currentEffectiveTier: check.currentEffectiveTier,
  });
}

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      { ok: false, error: "Hệ thống thanh toán chưa được cấu hình đầy đủ." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Vui lòng đăng nhập trước khi đăng ký gói cước." },
      { status: 401 }
    );
  }

  let body: { planCode?: string; billingMonths?: number };
  try {
    body = (await request.json()) as {
      planCode?: string;
      billingMonths?: number;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Dữ liệu yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  const planCode = body.planCode as PaidPlanCode;
  const billingMonths = Number(body.billingMonths) as BillingCycleMonths;

  if (planCode !== "pro" && planCode !== "agency") {
    return NextResponse.json(
      { ok: false, error: "Gói cước không hợp lệ." },
      { status: 400 }
    );
  }

  if (!BILLING_CYCLES.includes(billingMonths)) {
    return NextResponse.json(
      { ok: false, error: "Chu kỳ đăng ký phải là 1, 3, 6 hoặc 12 tháng." },
      { status: 400 }
    );
  }

  const eligibility = await checkFirstMonthEligibility(admin, user.id);
  if (eligibility.isBanned) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ.",
      },
      { status: 403 }
    );
  }

  // Prevent active Agency user from accidentally buying lower Pro tier
  if (
    PLANS[eligibility.currentEffectiveTier].rank > PLANS[planCode].rank
  ) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Bạn đang sử dụng gói Agency cao hơn. Bạn chỉ cần gia hạn thêm gói Agency.",
      },
      { status: 400 }
    );
  }

  // Compute authoritative price on server (client CANNOT tamper with price or promo flag!)
  const quote = calculateCyclePrice(
    planCode,
    billingMonths,
    eligibility.eligible
  );
  const paymentRef = generatePaymentRef(planCode);

  // Anti-Hoarding: Cancel all older unpaid pending QR orders of this user immediately
  await admin
    .from("subscriptions")
    .update({ status: "cancelled" })
    .eq("user_id", user.id)
    .eq("status", "pending");

  const { data: inserted, error: insertErr } = await admin
    .from("subscriptions")
    .insert({
      user_id: user.id,
      plan_code: planCode,
      billing_months: billingMonths,
      original_amount_vnd: quote.originalTotalVnd,
      discount_pct: quote.discountPct,
      is_first_month_promo: quote.isFirstMonthPromo,
      status: "pending",
      amount_vnd: quote.finalTotalVnd,
      payment_ref: paymentRef,
    })
    .select()
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json(
      {
        ok: false,
        error:
          insertErr?.message ??
          "Không thể tạo đơn thanh toán (nhớ chạy Migration 004 trên Supabase).",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    subscription: {
      id: inserted.id,
      userId: inserted.user_id,
      planCode: inserted.plan_code,
      billingMonths: inserted.billing_months ?? billingMonths,
      originalAmountVnd: Number(
        inserted.original_amount_vnd ?? quote.originalTotalVnd
      ),
      discountPct: Number(inserted.discount_pct ?? quote.discountPct),
      isFirstMonthPromo: Boolean(inserted.is_first_month_promo),
      status: inserted.status,
      amountVnd: Number(inserted.amount_vnd),
      paymentRef: inserted.payment_ref,
      startsAt: inserted.starts_at,
      endsAt: inserted.ends_at,
      createdAt: inserted.created_at,
    },
    quote,
  });
}
