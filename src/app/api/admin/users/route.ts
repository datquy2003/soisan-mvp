import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { evaluatePlanExpiry, PLANS } from "@/lib/payments/vietqr";
import type { PlanTier } from "@/lib/db/types";

export async function GET() {
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.response;

  const { admin, currentUserId } = guard;

  const [
    profilesRes,
    shopsRes,
    sessionsRes,
    subsRes,
    authUsersRes,
    openReportsRes,
  ] = await Promise.all([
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
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin
      .from("support_reports")
      .select("id, status")
      .in("status", ["open", "in_progress"]),
  ]);

  if (profilesRes.error) {
    console.error("[api/admin/users GET] query error:", profilesRes.error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể tải danh sách người dùng lúc này." },
      { status: 500 }
    );
  }

  // Map exact email verification status & login providers directly from Supabase auth.users
  const authInfoById = new Map<
    string,
    { isEmailVerified: boolean; emailConfirmedAt: string | null; providers: string[] }
  >();
  for (const au of authUsersRes.data?.users ?? []) {
    const rawProviders = Array.isArray(au.app_metadata?.providers)
      ? (au.app_metadata.providers as string[])
      : au.app_metadata?.provider
        ? [String(au.app_metadata.provider)]
        : ["email"];
    authInfoById.set(au.id, {
      isEmailVerified: Boolean(au.email_confirmed_at),
      emailConfirmedAt: au.email_confirmed_at ?? null,
      providers: rawProviders,
    });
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

  const now = new Date();
  const expiredUserIds: string[] = [];

  const users = (profilesRes.data ?? []).map((p) => {
    const authInfo = authInfoById.get(p.id);
    const evalState = evaluatePlanExpiry({
      planTier: (p.plan_tier as PlanTier) ?? "free",
      role: (p.role as "user" | "superadmin") ?? "user",
      planExpiresAt: p.plan_expires_at ?? null,
      now,
    });
    if (evalState.isExpired && p.plan_tier !== "free") {
      expiredUserIds.push(p.id);
    }
    return {
      id: p.id,
      email: p.email,
      fullName: p.full_name ?? p.email.split("@")[0],
      role: p.role ?? "user",
      isBanned: Boolean(p.is_banned),
      isEmailVerified: authInfo ? authInfo.isEmailVerified : true,
      emailConfirmedAt: authInfo?.emailConfirmedAt ?? null,
      authProviders: authInfo?.providers ?? ["email"],
      planTier: evalState.effectiveTier,
      monthlyOrderLimit:
        evalState.effectiveTier === "free"
          ? PLANS.free.monthlyOrderLimit
          : (p.monthly_order_limit ??
            PLANS[evalState.effectiveTier].monthlyOrderLimit),
      agencyBrandName: p.agency_brand_name ?? "",
      planStartedAt: p.plan_started_at ?? null,
      planExpiresAt: p.plan_expires_at ?? null,
      hasUsedFirstMonthPromo: Boolean(p.has_used_first_month_promo),
      createdAt: p.created_at,
      shopCount: shopCounts[p.id] ?? 0,
      sessionCount: sessionCounts[p.id] ?? 0,
      isSelf: p.id === currentUserId,
    };
  });

  // Automatically sync any expired paid profiles back to Free in DB in one batch
  if (expiredUserIds.length > 0) {
    await Promise.allSettled([
      admin
        .from("profiles")
        .update({
          plan_tier: "free",
          monthly_order_limit: PLANS.free.monthlyOrderLimit,
        })
        .in("id", expiredUserIds),
      admin
        .from("subscriptions")
        .update({ status: "expired" })
        .in("user_id", expiredUserIds)
        .eq("status", "active")
        .lte("ends_at", now.toISOString()),
    ]);
  }

  const totalRevenueVnd = (subsRes.data ?? []).reduce(
    (sum, s) => sum + Number(s.amount_vnd ?? 0),
    0
  );

  const activeReportRows = openReportsRes.error ? [] : (openReportsRes.data ?? []);
  const openReportIds: string[] = [];
  let inProgressReportsCount = 0;
  for (const row of activeReportRows) {
    if (row.status === "open") {
      openReportIds.push(String(row.id));
    } else if (row.status === "in_progress") {
      inProgressReportsCount += 1;
    }
  }

  const stats = {
    totalUsers: users.length,
    proUsers: users.filter((u) => u.planTier === "pro").length,
    agencyUsers: users.filter((u) => u.planTier === "agency").length,
    bannedUsers: users.filter((u) => u.isBanned).length,
    unverifiedUsers: users.filter((u) => !u.isBanned && !u.isEmailVerified)
      .length,
    openReportsCount: openReportIds.length,
    inProgressReportsCount,
    openReportIds,
    totalSessions: (sessionsRes.data ?? []).length,
    totalGmv,
    totalLeakCaught,
    totalRevenueVnd,
  };

  return NextResponse.json({ ok: true, stats, users });
}
