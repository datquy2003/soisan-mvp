import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  calculateCyclePrice,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  extractPaymentRefFromTransferContent,
  PLANS,
  shouldUpgradePlanTier,
  verifySepayAuthHeader,
} from "@/lib/payments/vietqr";
import type {
  BillingCycleMonths,
  PaidPlanCode,
  PlanTier,
} from "@/lib/db/types";

interface SepayWebhookPayload {
  id?: string | number;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  content?: string;
  transferType?: string;
  transferAmount?: number;
  referenceCode?: string;
}

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const secret = process.env.SEPAY_WEBHOOK_SECRET;

  if (!verifySepayAuthHeader(authHeader, secret)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized webhook signature" },
      { status: 401 }
    );
  }

  const admin = getSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Supabase admin client is not configured" },
      { status: 503 }
    );
  }

  let payload: SepayWebhookPayload;
  try {
    payload = (await request.json()) as SepayWebhookPayload;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  if (payload.transferType && payload.transferType !== "in") {
    return NextResponse.json({ ok: true, ignored: "outbound_transfer" });
  }

  const paymentRef = extractPaymentRefFromTransferContent(
    payload.content ?? ""
  );
  if (!paymentRef) {
    return NextResponse.json({
      ok: true,
      ignored: "no_soisan_payment_ref_found",
    });
  }

  const transferAmount = Number(payload.transferAmount ?? 0);

  const { data: sub, error: lookupErr } = await admin
    .from("subscriptions")
    .select("*")
    .eq("payment_ref", paymentRef)
    .single();

  if (lookupErr || !sub) {
    return NextResponse.json(
      { ok: false, error: "Subscription reference not found", paymentRef },
      { status: 404 }
    );
  }

  if (sub.status === "active") {
    return NextResponse.json({ ok: true, alreadyActivated: true, paymentRef });
  }

  if (sub.status === "cancelled" || sub.status === "expired") {
    return NextResponse.json(
      {
        ok: false,
        error: "Subscription reference was cancelled or expired",
        paymentRef,
      },
      { status: 410 }
    );
  }

  const planCode = sub.plan_code as PaidPlanCode;
  const billingMonths = (Number(sub.billing_months) || 1) as BillingCycleMonths;

  // Fetch user's current profile & past activated subscriptions for strict 1st-month promo anti-abuse check
  const [profileRes, pastSubsRes] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "plan_tier, role, plan_started_at, plan_expires_at, has_used_first_month_promo"
      )
      .eq("id", sub.user_id)
      .single(),
    admin
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", sub.user_id)
      .in("status", ["active", "expired"]),
  ]);

  const existingProfile = profileRes.data;
  const alreadyUsedPromo =
    Boolean(existingProfile?.has_used_first_month_promo) ||
    (pastSubsRes.count ?? 0) > 0;

  // Authoritative minimum expected amount recalculated independently on server:
  // Protects against both promo reuse AND any tampered subscription row
  const authoritativeQuote = calculateCyclePrice(
    planCode,
    billingMonths,
    !alreadyUsedPromo
  );
  const expectedAmount = Math.max(
    Number(sub.amount_vnd),
    authoritativeQuote.finalTotalVnd
  );

  if (transferAmount < expectedAmount) {
    return NextResponse.json(
      {
        ok: false,
        error: "Insufficient transfer amount",
        expectedAmount,
        transferAmount,
      },
      { status: 422 }
    );
  }

  const now = new Date();
  const evalCurrent = evaluatePlanExpiry({
    planTier: (existingProfile?.plan_tier as PlanTier | undefined) ?? "free",
    role:
      (existingProfile?.role as "user" | "superadmin" | undefined) ?? "user",
    planExpiresAt: existingProfile?.plan_expires_at,
    now,
  });

  const window = computeSubscriptionWindow({
    now,
    currentTier: evalCurrent.effectiveTier,
    currentStartedAt: existingProfile?.plan_started_at,
    currentExpiresAt: existingProfile?.plan_expires_at,
    incomingTier: planCode,
    billingMonths,
  });

  const { error: subUpdateErr } = await admin
    .from("subscriptions")
    .update({
      status: "active",
      provider_tx_id: String(payload.id ?? payload.referenceCode ?? ""),
      starts_at: now.toISOString(),
      ends_at: window.endsAt.toISOString(),
    })
    .eq("id", sub.id);

  if (subUpdateErr) {
    return NextResponse.json(
      { ok: false, error: subUpdateErr.message },
      { status: 500 }
    );
  }

  // Never downgrade an active Agency user to Pro; always mark has_used_first_month_promo = true!
  const nextTier = shouldUpgradePlanTier(evalCurrent.effectiveTier, planCode)
    ? planCode
    : evalCurrent.effectiveTier;
  const planMeta = PLANS[nextTier];

  const { error: profileErr } = await admin
    .from("profiles")
    .update({
      plan_tier: nextTier,
      monthly_order_limit: planMeta.monthlyOrderLimit,
      plan_started_at: window.startsAt.toISOString(),
      plan_expires_at: window.endsAt.toISOString(),
      has_used_first_month_promo: true,
    })
    .eq("id", sub.user_id);

  if (profileErr) {
    return NextResponse.json(
      { ok: false, error: profileErr.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    activated: true,
    paymentRef,
    planCode: nextTier,
    billingMonths,
    stackedRenewal: window.stackedRenewal,
    startsAt: window.startsAt.toISOString(),
    endsAt: window.endsAt.toISOString(),
  });
}
