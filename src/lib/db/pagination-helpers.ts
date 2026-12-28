import { evaluatePlanExpiry, PLANS } from "@/lib/payments/vietqr";
import { toSafeExternalHttpUrl } from "@/lib/security/url-safety";
import type { PlanTier } from "@/lib/db/types";

export const DEFAULT_POSTGREST_PAGE_SIZE = 1000;
export const DEFAULT_MAX_PAGINATION_PAGES = 200; // Up to 200,000 rows safely
export const DEFAULT_AUTH_USERS_PER_PAGE = 1000;
export const DEFAULT_MAX_AUTH_PAGES = 100; // Up to 100,000 auth users safely

export interface SupabasePageResult<T> {
  data: T[] | null;
  error: { message?: string } | null;
}

/**
 * Fetches all rows from a Supabase PostgREST query by paging through `.range(from, to)`
 * so queries exceeding Supabase's default 1,000-row limit are never silently truncated.
 *
 * Callers MUST include a deterministic `.order(...)` with a unique tie-breaker (e.g. `id`)
 * so rows cannot shift, duplicate, or be skipped between pages.
 */
export async function fetchAllSupabasePages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<SupabasePageResult<T>>,
  opts?: { pageSize?: number; maxPages?: number }
): Promise<{ data: T[]; error: { message?: string } | null; truncated: boolean }> {
  const pageSize = Math.max(
    1,
    Math.floor(opts?.pageSize ?? DEFAULT_POSTGREST_PAGE_SIZE)
  );
  const maxPages = Math.max(
    1,
    Math.floor(opts?.maxPages ?? DEFAULT_MAX_PAGINATION_PAGES)
  );

  const collected: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error) {
      return { data: collected, error, truncated: false };
    }

    const rows = data ?? [];
    if (rows.length > 0) {
      collected.push(...rows);
    }

    if (rows.length < pageSize) {
      return { data: collected, error: null, truncated: false };
    }
  }

  return { data: collected, error: null, truncated: true };
}

export interface AuthUsersPageResult<TUser> {
  data: { users?: TUser[] } | null;
  error: { message?: string } | null;
}

/**
 * Fetches all pages from `supabase.auth.admin.listUsers({ page, perPage })`
 * without hitting the 1,000-user single-page cap.
 */
export async function fetchAllAuthUsers<TUser>(
  fetchPage: (
    page: number,
    perPage: number
  ) => PromiseLike<AuthUsersPageResult<TUser>>,
  opts?: { perPage?: number; maxPages?: number }
): Promise<{
  users: TUser[];
  error: { message?: string } | null;
  truncated: boolean;
}> {
  const perPage = Math.max(
    1,
    Math.floor(opts?.perPage ?? DEFAULT_AUTH_USERS_PER_PAGE)
  );
  const maxPages = Math.max(
    1,
    Math.floor(opts?.maxPages ?? DEFAULT_MAX_AUTH_PAGES)
  );

  const users: TUser[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await fetchPage(page, perPage);
    if (error) {
      return { users, error, truncated: false };
    }

    const batch = data?.users ?? [];
    if (batch.length > 0) {
      users.push(...batch);
    }

    if (batch.length < perPage) {
      return { users, error: null, truncated: false };
    }
  }

  return { users, error: null, truncated: true };
}

/**
 * Splits an array into fixed-size chunks (useful for bulk `.in(...)` updates/queries).
 */
export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  const size = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export interface RawAdminProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  phone?: string | null;
  shopee_url?: string | null;
  tiktok_url?: string | null;
  role: string | null;
  is_banned: boolean | null;
  plan_tier: string | null;
  monthly_order_limit: number | null;
  agency_brand_name: string | null;
  plan_started_at: string | null;
  plan_expires_at: string | null;
  has_used_first_month_promo: boolean | null;
  created_at: string;
}

export interface RawAuthUserLike {
  id: string;
  email_confirmed_at?: string | null;
  app_metadata?: {
    provider?: unknown;
    providers?: unknown;
  } | null;
}

export interface AggregatedAdminUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  shopeeUrl: string;
  tiktokUrl: string;
  role: "user" | "superadmin";
  isBanned: boolean;
  isEmailVerified: boolean;
  emailConfirmedAt: string | null;
  authProviders: string[];
  planTier: PlanTier;
  monthlyOrderLimit: number;
  agencyBrandName: string;
  planStartedAt: string | null;
  planExpiresAt: string | null;
  hasUsedFirstMonthPromo: boolean;
  createdAt: string;
  shopCount: number;
  sessionCount: number;
  isSelf: boolean;
}

export interface AggregatedAdminOverview {
  users: AggregatedAdminUser[];
  expiredUserIds: string[];
  stats: {
    totalUsers: number;
    proUsers: number;
    agencyUsers: number;
    bannedUsers: number;
    unverifiedUsers: number;
    totalReportsCount: number;
    openReportsCount: number;
    unreadOpenReportsCount: number;
    inProgressReportsCount: number;
    openReportIds: string[];
    unreadOpenReportIds: string[];
    totalSessions: number;
    totalGmv: number;
    totalLeakCaught: number;
    totalRevenueVnd: number;
  };
}

export interface AdminSqlAggregates {
  shopCounts: Record<string, number>;
  sessionCounts: Record<string, number>;
  totalSessions: number;
  totalGmv: number;
  totalLeakCaught: number;
  totalRevenueVnd: number;
}

/**
 * Pure aggregation for `/api/admin/users` and SSR `/admin` so both SQL RPC
 * aggregates and legacy multi-page fallbacks share identical user/stats logic.
 */
export function aggregateAdminOverview(params: {
  profiles: RawAdminProfileRow[];
  shops?: Array<{ user_id: string }>;
  sessions?: Array<{
    user_id: string;
    total_gmv: number | string | null;
    potential_leak_amount: number | string | null;
  }>;
  subscriptions?: Array<{ amount_vnd: number | string | null }>;
  precomputedAggregates?: AdminSqlAggregates | null;
  authUsers: RawAuthUserLike[];
  activeReports: Array<{
    id: string | number;
    status: string;
    admin_seen_at?: string | null;
  }>;
  currentUserId: string;
  now?: Date;
}): AggregatedAdminOverview {
  const now = params.now ?? new Date();

  const authInfoById = new Map<
    string,
    {
      isEmailVerified: boolean;
      emailConfirmedAt: string | null;
      providers: string[];
    }
  >();

  for (const au of params.authUsers) {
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

  const shopCounts = new Map<string, number>();
  const sessionCounts = new Map<string, number>();
  let totalSessions = 0;
  let totalGmv = 0;
  let totalLeakCaught = 0;
  let totalRevenueVnd = 0;

  if (params.precomputedAggregates) {
    for (const [uid, cnt] of Object.entries(
      params.precomputedAggregates.shopCounts ?? {}
    )) {
      shopCounts.set(uid, Number(cnt ?? 0));
    }
    for (const [uid, cnt] of Object.entries(
      params.precomputedAggregates.sessionCounts ?? {}
    )) {
      sessionCounts.set(uid, Number(cnt ?? 0));
    }
    totalSessions = Number(params.precomputedAggregates.totalSessions ?? 0);
    totalGmv = Number(params.precomputedAggregates.totalGmv ?? 0);
    totalLeakCaught = Number(params.precomputedAggregates.totalLeakCaught ?? 0);
    totalRevenueVnd = Number(params.precomputedAggregates.totalRevenueVnd ?? 0);
  } else {
    for (const row of params.shops ?? []) {
      shopCounts.set(row.user_id, (shopCounts.get(row.user_id) ?? 0) + 1);
    }
    const sessions = params.sessions ?? [];
    totalSessions = sessions.length;
    for (const row of sessions) {
      sessionCounts.set(row.user_id, (sessionCounts.get(row.user_id) ?? 0) + 1);
      totalGmv += Number(row.total_gmv ?? 0);
      totalLeakCaught += Number(row.potential_leak_amount ?? 0);
    }
    for (const s of params.subscriptions ?? []) {
      totalRevenueVnd += Number(s.amount_vnd ?? 0);
    }
  }

  const expiredUserIds: string[] = [];
  let proUsers = 0;
  let agencyUsers = 0;
  let bannedUsers = 0;
  let unverifiedUsers = 0;

  const users: AggregatedAdminUser[] = params.profiles.map((p) => {
    const authInfo = authInfoById.get(p.id);
    const role: "user" | "superadmin" =
      p.role === "superadmin" ? "superadmin" : "user";
    const storedTier: PlanTier =
      p.plan_tier === "pro" || p.plan_tier === "agency" ? p.plan_tier : "free";
    const evalState = evaluatePlanExpiry({
      planTier: storedTier,
      role,
      planExpiresAt: p.plan_expires_at ?? null,
      now,
    });
    if (evalState.isExpired && storedTier !== "free") {
      expiredUserIds.push(p.id);
    }

    const isBanned = Boolean(p.is_banned);
    const isEmailVerified = authInfo ? authInfo.isEmailVerified : true;

    if (evalState.effectiveTier === "pro") proUsers += 1;
    if (evalState.effectiveTier === "agency") agencyUsers += 1;
    if (isBanned) bannedUsers += 1;
    if (!isBanned && !isEmailVerified) unverifiedUsers += 1;

    return {
      id: p.id,
      email: p.email,
      fullName: p.full_name ?? p.email.split("@")[0],
      phone: (p.phone ?? "").trim(),
      shopeeUrl: toSafeExternalHttpUrl(p.shopee_url ?? ""),
      tiktokUrl: toSafeExternalHttpUrl(p.tiktok_url ?? ""),
      role,
      isBanned,
      isEmailVerified,
      emailConfirmedAt: authInfo?.emailConfirmedAt ?? null,
      authProviders: authInfo?.providers ?? ["email"],
      planTier: evalState.effectiveTier,
      monthlyOrderLimit:
        evalState.effectiveTier === "free"
          ? PLANS.free.monthlyOrderLimit
          : (p.monthly_order_limit ??
            PLANS[evalState.effectiveTier].monthlyOrderLimit),
      agencyBrandName: p.agency_brand_name ?? "",
      planStartedAt:
        evalState.effectiveTier === "free" ? null : (p.plan_started_at ?? null),
      planExpiresAt:
        evalState.effectiveTier === "free" ? null : (p.plan_expires_at ?? null),
      hasUsedFirstMonthPromo: Boolean(p.has_used_first_month_promo),
      createdAt: p.created_at,
      shopCount: shopCounts.get(p.id) ?? 0,
      sessionCount: sessionCounts.get(p.id) ?? 0,
      isSelf: p.id === params.currentUserId,
    };
  });

  const openReportIds: string[] = [];
  const unreadOpenReportIds: string[] = [];
  let inProgressReportsCount = 0;
  for (const row of params.activeReports) {
    if (row.status === "open") {
      const id = String(row.id);
      openReportIds.push(id);
      if (!row.admin_seen_at) {
        unreadOpenReportIds.push(id);
      }
    } else if (row.status === "in_progress") {
      inProgressReportsCount += 1;
    }
  }

  return {
    users,
    expiredUserIds,
    stats: {
      totalUsers: users.length,
      proUsers,
      agencyUsers,
      bannedUsers,
      unverifiedUsers,
      totalReportsCount: params.activeReports.length,
      openReportsCount: openReportIds.length,
      unreadOpenReportsCount: unreadOpenReportIds.length,
      inProgressReportsCount,
      openReportIds,
      unreadOpenReportIds,
      totalSessions,
      totalGmv,
      totalLeakCaught,
      totalRevenueVnd,
    },
  };
}
