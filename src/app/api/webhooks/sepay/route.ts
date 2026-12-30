import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { syncUserPlanLocksInDb } from "@/lib/db/server-plan-locks";
import {
  type ActiveProProrationContext,
  calculateCyclePrice,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  extractPaymentRefFromTransferContent,
  matchesConfiguredBankAccount,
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

  if (
    !matchesConfiguredBankAccount(
      payload.accountNumber,
      process.env.NEXT_PUBLIC_VIETQR_ACCOUNT_NO
    )
  ) {
    return NextResponse.json({ ok: true, ignored: "account_number_mismatch" });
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

  const providerTxId = String(payload.id ?? payload.referenceCode ?? "").trim();
  if (providerTxId) {
    const { data: existingTx } = await admin
      .from("subscriptions")
      .select("id, payment_ref")
      .eq("provider_tx_id", providerTxId)
      .maybeSingle();

    if (existingTx) {
      return NextResponse.json({
        ok: true,
        alreadyActivated: true,
        paymentRef: existingTx.payment_ref ?? paymentRef,
      });
    }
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
  const now = new Date();

  const [profileRes, pastSubsRes, latestActiveProRes] = await Promise.all([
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
    admin
      .from("subscriptions")
      .select("id, status, amount_vnd, starts_at, ends_at")
      .eq("user_id", sub.user_id)
      .eq("plan_code", "pro")
      .in("status", ["active", "expired"])
      .order("ends_at", { ascending: false }),
  ]);

  const existingProfile = profileRes.data;
  const evalCurrent = evaluatePlanExpiry({
    planTier: (existingProfile?.plan_tier as PlanTier | undefined) ?? "free",
    role:
      (existingProfile?.role as "user" | "superadmin" | undefined) ?? "user",
    planExpiresAt: existingProfile?.plan_expires_at,
    now,
  });

  // Never let a stale lower-tier pending invoice (e.g. Pro) overwrite or shorten an active higher tier (e.g. Agency)
  if (PLANS[evalCurrent.effectiveTier].rank > PLANS[planCode].rank) {
    await admin
      .from("subscriptions")
      .update({ status: "cancelled" })
      .eq("id", sub.id)
      .eq("status", "pending");
    return NextResponse.json(
      {
        ok: false,
        error: "Cannot activate lower-tier invoice while a higher-tier plan is active",
        paymentRef,
        currentTier: evalCurrent.effectiveTier,
        incomingTier: planCode,
      },
      { status: 409 }
    );
  }

  const alreadyUsedPromo =
    Boolean(existingProfile?.has_used_first_month_promo) ||
    (pastSubsRes.count ?? 0) > 0;

  // Compute prorated context at the exact subscription creation timestamp (sub.created_at)
  // so bank-transfer delay or plan expiry between QR creation and payment arrival never causes a false 422!
  const quoteRefMoment = sub.created_at ? new Date(sub.created_at) : now;
  const quoteAgeMs = Math.max(0, now.getTime() - quoteRefMoment.getTime());
  const IN_FLIGHT_PRO_GRACE_MS = 30 * 60 * 1000; // 30 minutes grace for bank transfer in flight during expiry

  const evalAtQuoteMoment = evaluatePlanExpiry({
    planTier: (existingProfile?.plan_tier as PlanTier | undefined) ?? "free",
    role:
      (existingProfile?.role as "user" | "superadmin" | undefined) ?? "user",
    planExpiresAt: existingProfile?.plan_expires_at,
    now: quoteRefMoment,
  });

  const quoteRefMs = quoteRefMoment.getTime();
  const proRowsAtQuote = (latestActiveProRes.data ?? []).filter((row) => {
    if (!row.ends_at) return false;
    const endMs = new Date(row.ends_at).getTime();
    if (Number.isNaN(endMs) || endMs <= quoteRefMs) return false;
    if (row.status === "active") return true;
    return row.status === "expired" && quoteAgeMs <= IN_FLIGHT_PRO_GRACE_MS;
  });

  const proWasActiveAtQuote = proRowsAtQuote.length > 0;

  const effectiveTierAtQuote: PlanTier =
    evalAtQuoteMoment.effectiveTier === "pro" ||
    (evalAtQuoteMoment.effectiveTier === "free" && proWasActiveAtQuote)
      ? "pro"
      : evalAtQuoteMoment.effectiveTier;

  const prorationSegments = proRowsAtQuote.map((row) => ({
    paidAmountVnd: Number(row.amount_vnd ?? 0),
    startsAt: row.starts_at ?? existingProfile?.plan_started_at,
    expiresAt: row.ends_at ?? existingProfile?.plan_expires_at,
  }));

  const prorationCtx: ActiveProProrationContext | null =
    effectiveTierAtQuote === "pro" && prorationSegments.length > 0
      ? {
          currentTier: "pro",
          paidAmountVnd: prorationSegments.reduce(
            (sum, s) => sum + s.paidAmountVnd,
            0
          ),
          startsAt: prorationSegments[0].startsAt,
          expiresAt: prorationSegments[0].expiresAt,
          activeProSegments: prorationSegments,
          now: quoteRefMoment,
        }
      : null;

  const eligibleAtQuote = !alreadyUsedPromo && effectiveTierAtQuote === "free";

  const authoritativeQuote = calculateCyclePrice(
    planCode,
    billingMonths,
    eligibleAtQuote,
    prorationCtx
  );

  // Enforce whichever is higher if promo was abused; allow exact server-recorded sub.amount_vnd when valid
  const expectedAmount =
    sub.is_first_month_promo && alreadyUsedPromo
      ? authoritativeQuote.finalTotalVnd
      : Math.max(Number(sub.amount_vnd), authoritativeQuote.finalTotalVnd);

  if (
    !Number.isFinite(transferAmount) ||
    transferAmount <= 0 ||
    transferAmount < expectedAmount
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "Insufficient transfer amount",
        expectedAmount,
        transferAmount: Number.isFinite(transferAmount) ? transferAmount : 0,
      },
      { status: 422 }
    );
  }

  const window = computeSubscriptionWindow({
    now,
    currentTier: evalCurrent.effectiveTier,
    currentStartedAt: existingProfile?.plan_started_at,
    currentExpiresAt: existingProfile?.plan_expires_at,
    incomingTier: planCode,
    billingMonths,
  });

  // Atomically claim the pending subscription FIRST (prevents duplicate activation / double-stacking under concurrent SePay retries!)
  // For stacked renewals, record exact non-overlapping period [previousExpiry, newExpiry] so multi-segment proration stays 100% accurate.
  const subPeriodStartIso =
    window.stackedRenewal && existingProfile?.plan_expires_at
      ? existingProfile.plan_expires_at
      : now.toISOString();

  const { data: claimedSub, error: subUpdateErr } = await admin
    .from("subscriptions")
    .update({
      status: "active",
      provider_tx_id: providerTxId || null,
      starts_at: subPeriodStartIso,
      ends_at: window.endsAt.toISOString(),
    })
    .eq("id", sub.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (subUpdateErr) {
    // Handle unique constraint collision on provider_tx_id cleanly as idempotent replay
    if (subUpdateErr.code === "23505") {
      return NextResponse.json({ ok: true, alreadyActivated: true, paymentRef });
    }
    console.error("[webhook/sepay] subscription claim failed:", subUpdateErr.message);
    return NextResponse.json(
      { ok: false, error: "Failed to activate subscription" },
      { status: 500 }
    );
  }

  if (!claimedSub) {
    return NextResponse.json({ ok: true, alreadyActivated: true, paymentRef });
  }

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
    console.error("[webhook/sepay] profile upgrade failed:", profileErr.message);
    // Roll back claimed subscription to 'pending' so SePay webhook retries can recover cleanly
    await admin
      .from("subscriptions")
      .update({
        status: "pending",
        provider_tx_id: null,
        starts_at: null,
        ends_at: null,
      })
      .eq("id", sub.id)
      .eq("status", "active");
    return NextResponse.json(
      { ok: false, error: "Failed to update account tier" },
      { status: 500 }
    );
  }

  // Paid upgrade or renewal succeeded: unlock eligible preserved shops & audit sessions up to `nextTier` quota!
  await syncUserPlanLocksInDb(admin, sub.user_id, true);

  // AFTER profile upgrade succeeds: if upgrading to Agency, mark ALL prior active Pro subscriptions
  // as superseded ('expired') AND cancel any stale pending Pro invoices so they cannot interfere later!
  if (planCode === "agency") {
    await Promise.all([
      admin
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("user_id", sub.user_id)
        .eq("plan_code", "pro")
        .eq("status", "active")
        .neq("id", sub.id),
      admin
        .from("subscriptions")
        .update({ status: "cancelled" })
        .eq("user_id", sub.user_id)
        .eq("plan_code", "pro")
        .eq("status", "pending")
        .neq("id", sub.id),
    ]);
  }

  return NextResponse.json({
    ok: true,
    activated: true,
    paymentRef,
    planCode: nextTier,
    billingMonths,
    stackedRenewal: window.stackedRenewal,
    bonusDaysAdded: window.bonusDaysAdded,
    startsAt: window.startsAt.toISOString(),
    endsAt: window.endsAt.toISOString(),
  });
}
