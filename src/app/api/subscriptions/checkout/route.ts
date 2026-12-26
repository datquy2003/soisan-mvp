import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  type ActiveProProrationContext,
  BILLING_CYCLES,
  calculateCyclePrice,
  evaluatePlanExpiry,
  generatePaymentRef,
  PLANS,
} from "@/lib/payments/vietqr";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import { getRequestLocale } from "@/lib/i18n/locale-manager";
import type {
  BillingCycleMonths,
  PaidPlanCode,
  PlanTier,
} from "@/lib/db/types";

async function getUserBillingContext(
  admin: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  userId: string,
  now: Date = new Date()
): Promise<{
  eligible: boolean;
  currentEffectiveTier: PlanTier;
  isBanned: boolean;
  prorationCtx: ActiveProProrationContext | null;
}> {
  const [profileRes, pastSubsRes, latestActiveProRes] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "plan_tier, role, is_banned, plan_started_at, plan_expires_at, has_used_first_month_promo"
      )
      .eq("id", userId)
      .single(),
    admin
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", ["active", "expired"]),
    admin
      .from("subscriptions")
      .select("amount_vnd, starts_at, ends_at")
      .eq("user_id", userId)
      .eq("plan_code", "pro")
      .eq("status", "active")
      .gt("ends_at", now.toISOString())
      .order("ends_at", { ascending: false }),
  ]);

  const prof = profileRes.data;
  const pastCount = pastSubsRes.count ?? 0;
  const hasUsedFlag = Boolean(prof?.has_used_first_month_promo);

  const evalState = evaluatePlanExpiry({
    planTier: (prof?.plan_tier as PlanTier | undefined) ?? "free",
    role: (prof?.role as "user" | "superadmin" | undefined) ?? "user",
    planExpiresAt: prof?.plan_expires_at,
    now,
  });

  const activeProRows = latestActiveProRes.data ?? [];
  let prorationCtx: ActiveProProrationContext | null = null;
  if (evalState.effectiveTier === "pro" && activeProRows.length > 0) {
    const segments = activeProRows.map((row) => ({
      paidAmountVnd: Number(row.amount_vnd ?? 0),
      startsAt: row.starts_at ?? prof?.plan_started_at,
      expiresAt: row.ends_at ?? prof?.plan_expires_at,
    }));
    const latest = segments[0];
    prorationCtx = {
      currentTier: "pro",
      paidAmountVnd: segments.reduce((sum, s) => sum + s.paidAmountVnd, 0),
      startsAt: latest.startsAt,
      expiresAt: latest.expiresAt,
      activeProSegments: segments,
      now,
    };
  }

  return {
    eligible:
      !hasUsedFlag && pastCount === 0 && evalState.effectiveTier === "free",
    currentEffectiveTier: evalState.effectiveTier,
    isBanned: Boolean(prof?.is_banned),
    prorationCtx,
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
      prorationCtx: null,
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
      prorationCtx: null,
    });
  }

  const quoteNow = new Date();
  const ctx = await getUserBillingContext(admin, user.id, quoteNow);
  // Strip server `now` before JSON serialization so the client always computes live proration
  // with `Date.now()` instead of receiving an ISO string on `prorationCtx.now`.
  const clientProrationCtx = ctx.prorationCtx
    ? {
        currentTier: ctx.prorationCtx.currentTier,
        paidAmountVnd: ctx.prorationCtx.paidAmountVnd,
        startsAt: ctx.prorationCtx.startsAt,
        expiresAt: ctx.prorationCtx.expiresAt,
        activeProSegments: ctx.prorationCtx.activeProSegments,
      }
    : null;
  return NextResponse.json({
    ok: true,
    authenticated: true,
    eligibleForFirstMonthPromo: ctx.eligible,
    currentEffectiveTier: ctx.currentEffectiveTier,
    prorationCtx: clientProrationCtx,
  });
}

export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const locale = getRequestLocale(request);
  const isEn = locale === "en";
  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Payment system is not fully configured."
          : "Hệ thống thanh toán chưa được cấu hình đầy đủ.",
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
          ? "Please sign in before subscribing to a plan."
          : "Vui lòng đăng nhập trước khi đăng ký gói cước.",
      },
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
      {
        ok: false,
        error: isEn ? "Invalid request payload." : "Dữ liệu yêu cầu không hợp lệ.",
      },
      { status: 400 }
    );
  }

  const planCode = body.planCode as PaidPlanCode;
  const billingMonths = Number(body.billingMonths) as BillingCycleMonths;

  if (planCode !== "pro" && planCode !== "agency") {
    return NextResponse.json(
      {
        ok: false,
        error: isEn ? "Invalid plan selected." : "Gói cước không hợp lệ.",
      },
      { status: 400 }
    );
  }

  if (!BILLING_CYCLES.includes(billingMonths)) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Billing cycle must be 1, 3, 6, or 12 months."
          : "Chu kỳ đăng ký phải là 1, 3, 6 hoặc 12 tháng.",
      },
      { status: 400 }
    );
  }

  const quoteNow = new Date();
  const ctx = await getUserBillingContext(admin, user.id, quoteNow);
  if (ctx.isBanned) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "This account has been suspended. Please contact support for assistance."
          : "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ.",
      },
      { status: 403 }
    );
  }

  if (PLANS[ctx.currentEffectiveTier].rank > PLANS[planCode].rank) {
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "You are already on the higher Agency plan. You can simply renew your Agency plan."
          : "Bạn đang sử dụng gói Agency cao hơn. Bạn chỉ cần gia hạn thêm gói Agency.",
      },
      { status: 400 }
    );
  }

  const quote = calculateCyclePrice(
    planCode,
    billingMonths,
    ctx.eligible,
    ctx.prorationCtx,
    locale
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
      created_at: quoteNow.toISOString(),
    })
    .select()
    .single();

  if (insertErr || !inserted) {
    console.error("[api/subscriptions/checkout] insert error:", insertErr?.message);
    return NextResponse.json(
      {
        ok: false,
        error: isEn
          ? "Unable to create payment order right now. Please try again."
          : "Không thể tạo đơn thanh toán lúc này. Vui lòng thử lại.",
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
      proratedCreditVnd: quote.proratedCreditVnd,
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
