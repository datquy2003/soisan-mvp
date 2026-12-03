import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  extractPaymentRefFromTransferContent,
  PLANS,
  shouldUpgradePlanTier,
  verifySepayAuthHeader,
} from "@/lib/payments/vietqr";
import type { PlanTier } from "@/lib/db/types";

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

/**
 * SePay VietQR Webhook Endpoint
 * Configure in SePay Dashboard:
 * - URL: https://your-domain.vercel.app/api/webhooks/sepay
 * - Auth Type: API Key (Header: Authorization: Apikey <SEPAY_WEBHOOK_SECRET>)
 */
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

  // Only process incoming bank transfers ("in")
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

  // Look up matching pending subscription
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

  const expectedAmount = Number(sub.amount_vnd);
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
  const endsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const planCode = sub.plan_code as "pro" | "agency";
  const planMeta = PLANS[planCode];

  const { error: subUpdateErr } = await admin
    .from("subscriptions")
    .update({
      status: "active",
      provider_tx_id: String(payload.id ?? payload.referenceCode ?? ""),
      starts_at: now.toISOString(),
      ends_at: endsAt.toISOString(),
    })
    .eq("id", sub.id);

  if (subUpdateErr) {
    return NextResponse.json(
      { ok: false, error: subUpdateErr.message },
      { status: 500 }
    );
  }

  // Never accidentally downgrade an active Agency user down to Pro
  const { data: existingProfile } = await admin
    .from("profiles")
    .select("plan_tier")
    .eq("id", sub.user_id)
    .single();

  const currentTier = (existingProfile?.plan_tier as PlanTier | undefined) ?? "free";
  if (shouldUpgradePlanTier(currentTier, planCode)) {
    const { error: profileErr } = await admin
      .from("profiles")
      .update({
        plan_tier: planCode,
        monthly_order_limit: planMeta.monthlyOrderLimit,
      })
      .eq("id", sub.user_id);

    if (profileErr) {
      return NextResponse.json(
        { ok: false, error: profileErr.message },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    activated: true,
    paymentRef,
    planCode,
    endsAt: endsAt.toISOString(),
  });
}
