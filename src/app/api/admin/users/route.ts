import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";

export async function GET() {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { admin, currentUserId } = guard;

  const [profilesRes, shopsRes, sessionsRes, subsRes] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "id, email, full_name, role, is_banned, plan_tier, monthly_order_limit, agency_brand_name, plan_started_at, plan_expires_at, has_used_first_month_promo, created_at"
      )
      .order("created_at", { ascending: false }),
    admin.from("shops").select("user_id"),
    admin
      .from("audit_sessions")
      .select("user_id, total_gmv, potential_leak_amount"),
    admin
      .from("subscriptions")
      .select("amount_vnd, status")
      .in("status", ["active", "expired"]),
  ]);

  if (profilesRes.error) {
    return NextResponse.json(
      { ok: false, error: profilesRes.error.message },
      { status: 500 }
    );
  }

  const shopCounts: Record<string, number> = {};
  for (const row of shopsRes.data ?? []) {
    shopCounts[row.user_id] = (shopCounts[row.user_id] ?? 0) + 1;
  }

  const sessionCounts: Record<string, number> = {};
  let totalGmv = 0;
  let totalLeakCaught = 0;
  for (const row of sessionsRes.data ?? []) {
    sessionCounts[row.user_id] = (sessionCounts[row.user_id] ?? 0) + 1;
    totalGmv += Number(row.total_gmv ?? 0);
    totalLeakCaught += Number(row.potential_leak_amount ?? 0);
  }

  const users = (profilesRes.data ?? []).map((p) => ({
    id: p.id,
    email: p.email,
    fullName: p.full_name ?? p.email.split("@")[0],
    role: p.role ?? "user",
    isBanned: Boolean(p.is_banned),
    planTier: p.plan_tier ?? "free",
    monthlyOrderLimit: p.monthly_order_limit ?? 100,
    agencyBrandName: p.agency_brand_name ?? "",
    planStartedAt: p.plan_started_at ?? null,
    planExpiresAt: p.plan_expires_at ?? null,
    hasUsedFirstMonthPromo: Boolean(p.has_used_first_month_promo),
    createdAt: p.created_at,
    shopCount: shopCounts[p.id] ?? 0,
    sessionCount: sessionCounts[p.id] ?? 0,
    isSelf: p.id === currentUserId,
  }));

  const totalRevenueVnd = (subsRes.data ?? []).reduce(
    (sum, s) => sum + Number(s.amount_vnd ?? 0),
    0
  );

  const stats = {
    totalUsers: users.length,
    proUsers: users.filter((u) => u.planTier === "pro").length,
    agencyUsers: users.filter((u) => u.planTier === "agency").length,
    bannedUsers: users.filter((u) => u.isBanned).length,
    totalSessions: (sessionsRes.data ?? []).length,
    totalGmv,
    totalLeakCaught,
    totalRevenueVnd,
  };

  return NextResponse.json({ ok: true, stats, users });
}
