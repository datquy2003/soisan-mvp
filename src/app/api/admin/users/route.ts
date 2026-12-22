import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/supabase/require-superadmin";
import { PLANS } from "@/lib/payments/vietqr";
import {
  aggregateAdminOverview,
  chunkArray,
  fetchAllAuthUsers,
  fetchAllSupabasePages,
  type RawAdminProfileRow,
} from "@/lib/db/pagination-helpers";
import {
  isMissingSeenColumnsError,
  readUserInboxSeenMeta,
  resolveEffectiveSeenTimestamp,
} from "@/lib/support/server-read-state";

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
        .in("status", ["open", "in_progress"])
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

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
          .in("status", ["open", "in_progress"])
          .order("id", { ascending: true })
          .range(from, to)
      ),
      readUserInboxSeenMeta(admin, currentUserId),
    ]);
    activeReportsData = (fallbackReportsRes.error ? [] : fallbackReportsRes.data).map(
      (r) => ({
        ...r,
        admin_seen_at: resolveEffectiveSeenTimestamp(
          null,
          fallbackMeta.adminReportsSeen?.[String(r.id)]
        ),
      })
    );
  }

  if (profilesRes.error) {
    console.error("[api/admin/users GET] query error:", profilesRes.error.message);
    return NextResponse.json(
      { ok: false, error: "Không thể tải danh sách người dùng lúc này." },
      { status: 500 }
    );
  }

  const now = new Date();
  const { users, expiredUserIds, stats } = aggregateAdminOverview({
    profiles: profilesRes.data,
    shops: shopsRes.error ? [] : shopsRes.data,
    sessions: sessionsRes.error ? [] : sessionsRes.data,
    subscriptions: subsRes.error ? [] : subsRes.data,
    authUsers: authUsersRes.error ? [] : authUsersRes.users,
    activeReports: activeReportsData,
    currentUserId,
    now,
  });

  // Automatically sync any expired paid profiles back to Free in DB in safe chunks
  if (expiredUserIds.length > 0) {
    const idChunks = chunkArray(expiredUserIds, 500);
    await Promise.allSettled(
      idChunks.flatMap((chunk) => [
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
      ])
    );
  }

  return NextResponse.json({ ok: true, stats, users });
}
