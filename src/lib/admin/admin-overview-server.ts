import type { SupabaseClient } from "@supabase/supabase-js";
import { PLANS } from "@/lib/payments/vietqr";
import { syncUserPlanLocksInDb } from "@/lib/db/server-plan-locks";
import {
  aggregateAdminOverview,
  chunkArray,
  fetchAllAuthUsers,
  fetchAllSupabasePages,
  type AdminSqlAggregates,
  type AggregatedAdminOverview,
  type RawAdminProfileRow,
} from "@/lib/db/pagination-helpers";
import {
  isMissingSeenColumnsError,
  readUserInboxSeenMeta,
  resolveEffectiveSeenTimestamp,
} from "@/lib/support/server-read-state";

function parseSqlAggregates(raw: unknown): AdminSqlAggregates | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.totalSessions !== "number" &&
    typeof obj.totalSessions !== "string"
  ) {
    return null;
  }
  return {
    shopCounts:
      obj.shopCounts && typeof obj.shopCounts === "object"
        ? (obj.shopCounts as Record<string, number>)
        : {},
    sessionCounts:
      obj.sessionCounts && typeof obj.sessionCounts === "object"
        ? (obj.sessionCounts as Record<string, number>)
        : {},
    totalSessions: Number(obj.totalSessions ?? 0),
    totalGmv: Number(obj.totalGmv ?? 0),
    totalLeakCaught: Number(obj.totalLeakCaught ?? 0),
    totalRevenueVnd: Number(obj.totalRevenueVnd ?? 0),
  };
}

/**
 * Shared server-side Admin overview loader used by BOTH:
 * - SSR `src/app/admin/page.tsx` (eliminates client waterfall & duplicate Auth round-trips)
 * - `GET /api/admin/users` (manual refresh & API access)
 *
 * Uses Migration 015 `get_admin_dashboard_aggregates()` SQL RPC to aggregate shops,
 * sessions, GMV, leak, and revenue in Postgres (~3ms), with automatic fallback to
 * paged PostgREST queries if the RPC is unavailable.
 */
export async function loadAdminOverviewServer(params: {
  admin: SupabaseClient;
  currentUserId: string;
  scheduleBackgroundTask?: (task: () => Promise<void>) => void;
}): Promise<
  | { ok: true; data: AggregatedAdminOverview }
  | { ok: false; errorMessage: string }
> {
  const { admin, currentUserId, scheduleBackgroundTask } = params;

  const [profilesRes, rpcAggRes, authUsersRes, openReportsRes] =
    await Promise.all([
      fetchAllSupabasePages<RawAdminProfileRow>((from, to) =>
        admin
          .from("profiles")
          .select(
            "id, email, full_name, phone, shopee_url, tiktok_url, role, is_banned, plan_tier, monthly_order_limit, agency_brand_name, plan_started_at, plan_expires_at, has_used_first_month_promo, created_at"
          )
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
      admin.rpc("get_admin_dashboard_aggregates"),
      fetchAllAuthUsers((page, perPage) =>
        admin.auth.admin.listUsers({ page, perPage })
      ),
      fetchAllSupabasePages<{
        id: string;
        status: string;
        admin_seen_at?: string | null;
      }>((from, to) =>
        admin
          .from("support_reports")
          .select("id, status, admin_seen_at")
          .order("id", { ascending: true })
          .range(from, to)
      ),
    ]);

  if (profilesRes.error) {
    console.error("[loadAdminOverviewServer] profiles error:", profilesRes.error.message);
    return {
      ok: false,
      errorMessage: "Không thể tải danh sách người dùng lúc này.",
    };
  }

  let precomputedAggregates = rpcAggRes.error
    ? null
    : parseSqlAggregates(rpcAggRes.data);
  let fallbackShops: Array<{ user_id: string }> = [];
  let fallbackSessions: Array<{
    user_id: string;
    total_gmv: number | string | null;
    potential_leak_amount: number | string | null;
  }> = [];
  let fallbackSubs: Array<{ amount_vnd: number | string | null }> = [];

  // Seamless fallback if Migration 015 RPC hasn't been applied in a dev environment
  if (!precomputedAggregates) {
    const [shopsRes, sessionsRes, subsRes] = await Promise.all([
      fetchAllSupabasePages<{ user_id: string }>((from, to) =>
        admin
          .from("shops")
          .select("user_id")
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllSupabasePages<{
        user_id: string;
        total_gmv: number | string | null;
        potential_leak_amount: number | string | null;
      }>((from, to) =>
        admin
          .from("audit_sessions")
          .select("user_id, total_gmv, potential_leak_amount")
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllSupabasePages<{ amount_vnd: number | string | null }>((from, to) =>
        admin
          .from("subscriptions")
          .select("amount_vnd, status")
          .in("status", ["active", "expired"])
          .order("id", { ascending: true })
          .range(from, to)
      ),
    ]);
    fallbackShops = shopsRes.error ? [] : shopsRes.data;
    fallbackSessions = sessionsRes.error ? [] : sessionsRes.data;
    fallbackSubs = subsRes.error ? [] : subsRes.data;
    precomputedAggregates = null;
  }

  let activeReportsData: Array<{
    id: string;
    status: string;
    admin_seen_at?: string | null;
  }> = openReportsRes.error ? [] : openReportsRes.data;

  if (openReportsRes.error && isMissingSeenColumnsError(openReportsRes.error)) {
    const [fallbackReportsRes, fallbackMeta] = await Promise.all([
      fetchAllSupabasePages<{ id: string; status: string }>((from, to) =>
        admin
          .from("support_reports")
          .select("id, status")
          .order("id", { ascending: true })
          .range(from, to)
      ),
      readUserInboxSeenMeta(admin, currentUserId),
    ]);
    activeReportsData = (
      fallbackReportsRes.error ? [] : fallbackReportsRes.data
    ).map((r) => ({
      ...r,
      admin_seen_at: resolveEffectiveSeenTimestamp(
        null,
        fallbackMeta.adminReportsSeen?.[String(r.id)]
      ),
    }));
  }

  const now = new Date();
  const overview = aggregateAdminOverview({
    profiles: profilesRes.data,
    shops: fallbackShops,
    sessions: fallbackSessions,
    subscriptions: fallbackSubs,
    precomputedAggregates,
    authUsers: authUsersRes.error ? [] : authUsersRes.users,
    activeReports: activeReportsData,
    currentUserId,
    now,
  });

  // Sync expired paid profiles back to Free asynchronously so the Admin UI never blocks on DB writes
  if (overview.expiredUserIds.length > 0) {
    const syncExpiredTask = async () => {
      const idChunks = chunkArray(overview.expiredUserIds, 500);
      await Promise.allSettled([
        ...idChunks.flatMap((chunk) => [
          admin
            .from("profiles")
            .update({
              plan_tier: "free",
              monthly_order_limit: PLANS.free.monthlyOrderLimit,
              plan_started_at: null,
              plan_expires_at: null,
            })
            .in("id", chunk),
          admin
            .from("subscriptions")
            .update({ status: "expired" })
            .in("user_id", chunk)
            .eq("status", "active")
            .lte("ends_at", now.toISOString()),
        ]),
        ...overview.expiredUserIds.map((uid) =>
          syncUserPlanLocksInDb(admin, uid, false)
        ),
      ]);
    };

    if (scheduleBackgroundTask) {
      scheduleBackgroundTask(syncExpiredTask);
    } else {
      await syncExpiredTask();
    }
  }

  return { ok: true, data: overview };
}
