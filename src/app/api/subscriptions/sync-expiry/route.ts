import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { evaluatePlanExpiry, PLANS } from "@/lib/payments/vietqr";
import { syncUserPlanLocksInDb } from "@/lib/db/server-plan-locks";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import type { PlanTier } from "@/lib/db/types";

/**
 * Synchronizes expired subscriptions back to Free tier in PostgreSQL accurately to the second.
 */
export async function POST(request: Request) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const supabase = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ ok: true, synced: false });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: true, synced: false });
  }

  const { data: prof } = await admin
    .from("profiles")
    .select("id, plan_tier, role, plan_expires_at")
    .eq("id", user.id)
    .single();

  if (!prof) {
    return NextResponse.json({ ok: true, synced: false });
  }

  const now = new Date();
  const evalState = evaluatePlanExpiry({
    planTier: prof.plan_tier as PlanTier,
    role: prof.role as "user" | "superadmin",
    planExpiresAt: prof.plan_expires_at,
    now,
  });

  if (!evalState.isExpired) {
    return NextResponse.json({
      ok: true,
      synced: false,
      msRemaining: evalState.msRemaining,
    });
  }

  // Flip all active subscriptions of this expired account to 'expired' and downgrade profile cleanly to 'free'
  // (clears stale plan_started_at/plan_expires_at on profiles; full history stays in subscriptions,
  // and has_used_first_month_promo stays true!)
  await Promise.all([
    admin
      .from("subscriptions")
      .update({ status: "expired" })
      .eq("user_id", user.id)
      .eq("status", "active"),
    admin
      .from("profiles")
      .update({
        plan_tier: "free",
        monthly_order_limit: PLANS.free.monthlyOrderLimit,
        plan_started_at: null,
        plan_expires_at: null,
      })
      .eq("id", user.id),
  ]);

  // Stamp persistent soft-locks on excess shops (>1) & excess/locked-shop sessions (>2) with Zero Promotion
  await syncUserPlanLocksInDb(admin, user.id, false);

  return NextResponse.json({ ok: true, synced: true, downgradedTo: "free" });
}
