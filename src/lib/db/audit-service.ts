import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  broadcastForceSignOut,
  clearTabSessionMarkers,
  ensureActiveTabSession,
  FRESH_AUTH_COOKIE_NAME,
} from "@/lib/auth/session-lifecycle";
import { extractAuthProviders } from "@/lib/auth/account-status";
import {
  buildClaimDeadlinePostgrestOrFilter,
  DEFAULT_CLAIM_WINDOW_DAYS,
  summarizeDashboardClaimAlerts,
  type DashboardClaimDeadlineAlerts,
  type DashboardDeadlineOrderRow,
} from "@/lib/reconcile/claim-deadline";
import type {
  AuditSessionRecord,
  BillingCycleMonths,
  PaidPlanCode,
  SavedOrderRecord,
  ShopRecord,
  SubscriptionRecord,
  SupportReportRecord,
  TicketStatus,
  UserProfile,
} from "@/lib/db/types";
import type {
  ColumnMapping,
  Platform,
  ReconciliationResult,
} from "@/lib/reconcile/types";
import {
  type ActiveProProrationContext,
  calculateCyclePrice,
  canAccessPlanFeature,
  computeSubscriptionWindow,
  evaluatePlanExpiry,
  generatePaymentRef,
  PLANS,
} from "@/lib/payments/vietqr";
import {
  getShopQuotaExceededMessage,
  validateShopInput,
} from "@/lib/db/shop-helpers";
import {
  summarizeCappedOrderSlice,
  type FreeCappedSessionSliceSummary,
} from "@/lib/db/entitlement-locks";
import { chunkArray, fetchAllSupabasePages } from "@/lib/db/pagination-helpers";
import { validateSessionRename } from "@/lib/reconcile/report-summary";
import { resolveEffectiveAvatarUrl } from "@/lib/profile/validation";
import {
  isRefreshTokenRaceError,
  isTransientAuthError,
  syncClientAvatarCache,
} from "@/lib/security/auth-gates";
import type { UnreadSupportSummary } from "@/lib/support/inbox-helpers";

const LOCAL_SHOPS_KEY = "soisan_local_shops_v1";
const LOCAL_SESSIONS_KEY = "soisan_local_sessions_v1";
const LOCAL_ORDERS_PREFIX = "soisan_local_orders_v1_";
const LOCAL_SKU_PREFIX = "soisan_local_sku_v1_";
const LOCAL_PROFILE_KEY = "soisan_local_profile_v1";

// ============================================================================
// Lightweight SWR In-Memory Cache & In-Flight Request Deduplicator (0ms Tab Switch!)
// ============================================================================
const CACHE_FRESH_TTL_MS = 30_000;

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}

export interface ShopSkuCostRow {
  skuCode: string;
  productName: string;
  costPrice: number;
  updatedAt: string;
}

export interface BillingPricingContext {
  eligibleForFirstMonthPromo: boolean;
  prorationCtx: ActiveProProrationContext | null;
}

export interface AdminUserRow {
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
  planTier: "free" | "pro" | "agency";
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

export interface AdminStats {
  totalUsers: number;
  proUsers: number;
  agencyUsers: number;
  bannedUsers: number;
  unverifiedUsers: number;
  totalReportsCount?: number;
  openReportsCount?: number;
  unreadOpenReportsCount?: number;
  inProgressReportsCount?: number;
  openReportIds?: string[];
  unreadOpenReportIds?: string[];
  totalSessions: number;
  totalGmv: number;
  totalLeakCaught: number;
  totalRevenueVnd: number;
}

export interface AdminDashboardSnapshot {
  stats: AdminStats | null;
  users: AdminUserRow[];
}

export interface AdminReportsSnapshot {
  reports: SupportReportRecord[];
  migrationPending: boolean;
}

export interface RecoveredTicketStats {
  totalAmount: number;
  totalCount: number;
  bySessionId: Record<string, { amount: number; count: number }>;
}

export interface ProfilePageSnapshot {
  profile: UserProfile;
  authMeta: {
    isEmailVerified: boolean;
    providers: string[];
    hasPassword: boolean;
  };
  reportsCount: number;
}

let profileCache: CacheEntry<UserProfile | null> | null = null;
let profileDetailsCache: CacheEntry<ProfilePageSnapshot> | null = null;
let shopsCache: CacheEntry<ShopRecord[]> | null = null;
let sessionsCache: CacheEntry<AuditSessionRecord[]> | null = null;
let billingCtxCache: CacheEntry<BillingPricingContext> | null = null;
let adminSnapshotCache: CacheEntry<AdminDashboardSnapshot> | null = null;
let adminReportsCache: CacheEntry<AdminReportsSnapshot> | null = null;
let myReportsCache: CacheEntry<SupportReportRecord[]> | null = null;
let supportUnreadCache: CacheEntry<UnreadSupportSummary> | null = null;
let recoveredStatsCache: CacheEntry<RecoveredTicketStats> | null = null;
let dashboardClaimAlertsCache: CacheEntry<DashboardClaimDeadlineAlerts> | null =
  null;
const shopSessionsCache = new Map<string, CacheEntry<AuditSessionRecord[]>>();
const shopSkuRowsCache = new Map<string, CacheEntry<ShopSkuCostRow[]>>();
const shopSkuMapCache = new Map<string, CacheEntry<Record<string, number>>>();
const sessionDetailCache = new Map<
  string,
  CacheEntry<{ session: AuditSessionRecord; orders: SavedOrderRecord[] }>
>();
const freeCappedSliceCache = new Map<
  string,
  CacheEntry<FreeCappedSessionSliceSummary>
>();

const inFlightMap = new Map<string, Promise<unknown>>();
let authListenerBound = false;

function isFresh<T>(
  entry: CacheEntry<T> | null | undefined,
  ttlMs: number = CACHE_FRESH_TTL_MS
): boolean {
  return Boolean(entry && Date.now() - entry.fetchedAt < ttlMs);
}

function dedupeRequest<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightMap.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const p = fn().finally(() => {
    inFlightMap.delete(key);
  });
  inFlightMap.set(key, p);
  return p;
}

export function invalidateEntitlementDataCaches(): void {
  shopsCache = null;
  sessionsCache = null;
  recoveredStatsCache = null;
  dashboardClaimAlertsCache = null;
  shopSessionsCache.clear();
  shopSkuRowsCache.clear();
  shopSkuMapCache.clear();
  sessionDetailCache.clear();
  freeCappedSliceCache.clear();
}

export function invalidateAllClientCaches(): void {
  profileCache = null;
  profileDetailsCache = null;
  shopsCache = null;
  sessionsCache = null;
  billingCtxCache = null;
  adminSnapshotCache = null;
  adminReportsCache = null;
  myReportsCache = null;
  supportUnreadCache = null;
  recoveredStatsCache = null;
  dashboardClaimAlertsCache = null;
  shopSessionsCache.clear();
  shopSkuRowsCache.clear();
  shopSkuMapCache.clear();
  sessionDetailCache.clear();
  freeCappedSliceCache.clear();
  syncClientAvatarCache(null, null);
}

export function invalidateBillingAndProfileCache(): void {
  profileCache = null;
  profileDetailsCache = null;
  billingCtxCache = null;
  adminSnapshotCache = null;
}

/**
 * Seeds zero-latency client caches for confirmed unauthenticated guests
 * so navigating between "/", "/pricing", "/dashboard", "/guide", and "/login"
 * never triggers redundant network calls or skeleton flicker.
 */
function seedGuestCaches(): void {
  syncClientAvatarCache(null, null);
  const now = Date.now();
  profileCache = { value: null, fetchedAt: now };
  billingCtxCache = {
    value: { eligibleForFirstMonthPromo: true, prorationCtx: null },
    fetchedAt: now,
  };
  shopsCache = { value: [], fetchedAt: now };
  sessionsCache = { value: [], fetchedAt: now };
  recoveredStatsCache = {
    value: { totalAmount: 0, totalCount: 0, bySessionId: {} },
    fetchedAt: now,
  };
  dashboardClaimAlertsCache = {
    value: {
      windowDays: DEFAULT_CLAIM_WINDOW_DAYS,
      totalUrgentCount: 0,
      totalSoonCount: 0,
      totalActiveCount: 0,
      totalActiveAmount: 0,
      nearestDaysRemaining: null,
      bySession: [],
      bySessionId: {},
    },
    fetchedAt: now,
  };
}

export function setCachedProfile(nextProfile: UserProfile | null): void {
  const prev = profileCache?.value;
  if (
    prev &&
    nextProfile &&
    (prev.planTier !== nextProfile.planTier || prev.role !== nextProfile.role)
  ) {
    invalidateEntitlementDataCaches();
  }
  profileCache = { value: nextProfile, fetchedAt: Date.now() };
  syncClientAvatarCache(nextProfile?.id ?? null, nextProfile?.avatarUrl ?? null);
  if (nextProfile && profileDetailsCache?.value) {
    profileDetailsCache = {
      value: { ...profileDetailsCache.value, profile: nextProfile },
      fetchedAt: Date.now(),
    };
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("soisan-profile-updated", { detail: nextProfile })
    );
    if (nextProfile) {
      try {
        window.localStorage.setItem(
          "soisan_profile_sync_v1",
          JSON.stringify({ uid: nextProfile.id, ts: Date.now() })
        );
      } catch {
        // Ignore storage restrictions
      }
    }
  }
}

export function setAdminSnapshotCache(snapshot: AdminDashboardSnapshot): void {
  adminSnapshotCache = { value: snapshot, fetchedAt: Date.now() };
}

export function peekCachedAdminReports(): AdminReportsSnapshot | null {
  return adminReportsCache?.value ?? null;
}

export function setAdminReportsCache(snapshot: AdminReportsSnapshot): void {
  adminReportsCache = { value: snapshot, fetchedAt: Date.now() };
}

export function peekCachedProfileDetails(): ProfilePageSnapshot | null {
  return profileDetailsCache?.value ?? null;
}

export type ShopErrorCode =
  | "UNAUTHENTICATED"
  | "PLAN_LIMIT_REACHED"
  | "VALIDATION"
  | "UNKNOWN";

export class ShopActionError extends Error {
  readonly code: ShopErrorCode;
  constructor(code: ShopErrorCode, message: string) {
    super(message);
    this.name = "ShopActionError";
    this.code = code;
  }
}

export function setCachedProfileAuthMeta(
  nextAuthMeta: ProfilePageSnapshot["authMeta"]
): void {
  if (profileDetailsCache?.value) {
    profileDetailsCache = {
      value: { ...profileDetailsCache.value, authMeta: nextAuthMeta },
      fetchedAt: Date.now(),
    };
  }
  if (profileCache?.value) {
    const updatedProfile: UserProfile = {
      ...profileCache.value,
      hasPassword: nextAuthMeta.hasPassword,
    };
    profileCache = {
      value: updatedProfile,
      fetchedAt: Date.now(),
    };
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent<UserProfile>("soisan-profile-updated", {
          detail: updatedProfile,
        })
      );
    }
  }
}

export async function fetchProfilePageData(opts?: {
  forceRefresh?: boolean;
}): Promise<ProfilePageSnapshot | null> {
  if (!isSupabaseConfigured()) return null;
  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "expired") return null;

  if (
    !opts?.forceRefresh &&
    profileDetailsCache &&
    isFresh(profileDetailsCache)
  ) {
    return profileDetailsCache.value;
  }

  return dedupeRequest("fetchProfilePageData", async () => {
    const res = await fetch("/api/profile", { cache: "no-store" });
    if (res.status === 401) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      profile?: UserProfile;
      authMeta?: ProfilePageSnapshot["authMeta"];
      reportsCount?: number;
    };
    if (!res.ok || !data.ok || !data.profile) return null;
    const snap: ProfilePageSnapshot = {
      profile: data.profile,
      authMeta: data.authMeta ?? {
        isEmailVerified: true,
        providers: ["email"],
        hasPassword: true,
      },
      reportsCount:
        typeof data.reportsCount === "number" ? data.reportsCount : 0,
    };
    profileDetailsCache = { value: snap, fetchedAt: Date.now() };
    profileCache = { value: data.profile, fetchedAt: Date.now() };
    syncClientAvatarCache(data.profile.id, data.profile.avatarUrl);
    return snap;
  });
}

export async function fetchAdminSupportReports(opts?: {
  forceRefresh?: boolean;
}): Promise<AdminReportsSnapshot> {
  if (isSupabaseConfigured()) {
    const tabStatus = await ensureActiveTabSession();
    if (tabStatus === "expired") {
      return { reports: [], migrationPending: false };
    }
  }

  if (!opts?.forceRefresh && adminReportsCache && isFresh(adminReportsCache)) {
    return adminReportsCache.value;
  }

  return dedupeRequest("fetchAdminSupportReports", async () => {
    const res = await fetch("/api/admin/reports", { cache: "no-store" });
    const data = (await res.json()) as {
      ok?: boolean;
      reports?: SupportReportRecord[];
      migrationPending?: boolean;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error ?? "Không thể tải danh sách báo cáo sự cố.");
    }
    const snap: AdminReportsSnapshot = {
      reports: data.reports ?? [],
      migrationPending: Boolean(data.migrationPending),
    };
    adminReportsCache = { value: snap, fetchedAt: Date.now() };
    return snap;
  });
}

export function peekCachedSupportUnread(): UnreadSupportSummary | null {
  return supportUnreadCache?.value ?? null;
}

export async function fetchSupportUnreadSummary(opts?: {
  forceRefresh?: boolean;
}): Promise<UnreadSupportSummary> {
  const empty: UnreadSupportSummary = {
    userUnreadReplies: 0,
    adminUnreadOpen: 0,
    adminInProgress: 0,
  };
  if (!isSupabaseConfigured()) return empty;
  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") return empty;

  if (
    !opts?.forceRefresh &&
    supportUnreadCache &&
    isFresh(supportUnreadCache, 45_000)
  ) {
    return supportUnreadCache.value;
  }

  return dedupeRequest("fetchSupportUnreadSummary", async () => {
    const res = await fetch("/api/support-reports/unread-count", {
      cache: "no-store",
    });
    if (!res.ok) return supportUnreadCache?.value ?? empty;
    const data = (await res.json()) as {
      ok?: boolean;
      userUnreadReplies?: number;
      adminUnreadOpen?: number;
      adminInProgress?: number;
    };
    if (!data.ok) return supportUnreadCache?.value ?? empty;
    const summary: UnreadSupportSummary = {
      userUnreadReplies: Number(data.userUnreadReplies ?? 0),
      adminUnreadOpen: Number(data.adminUnreadOpen ?? 0),
      adminInProgress: Number(data.adminInProgress ?? 0),
    };
    supportUnreadCache = { value: summary, fetchedAt: Date.now() };
    return summary;
  });
}

export async function markMySupportRepliesSeenInDb(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (supportUnreadCache?.value) {
    supportUnreadCache = {
      value: { ...supportUnreadCache.value, userUnreadReplies: 0 },
      fetchedAt: Date.now(),
    };
  }
  try {
    await fetch("/api/support-reports/mark-seen", {
      method: "POST",
      cache: "no-store",
    });
  } catch {
    // Non-fatal network hiccup; local optimistic state already cleared
  }
}

export async function markAdminSupportReportsSeenInDb(
  reportIds?: string[]
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (supportUnreadCache?.value) {
    supportUnreadCache = {
      value: { ...supportUnreadCache.value, adminUnreadOpen: 0 },
      fetchedAt: Date.now(),
    };
  }
  try {
    await fetch("/api/admin/reports/mark-seen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reportIds }),
      cache: "no-store",
    });
  } catch {
    // Non-fatal network hiccup; local optimistic state already cleared
  }
}

export function peekCachedMyReports(): SupportReportRecord[] | null {
  return myReportsCache?.value ?? null;
}

export function setCachedMyReports(list: SupportReportRecord[]): void {
  myReportsCache = { value: list, fetchedAt: Date.now() };
}

export function invalidateMyReportsCache(): void {
  myReportsCache = null;
}

export async function fetchMySupportReports(opts?: {
  forceRefresh?: boolean;
}): Promise<SupportReportRecord[]> {
  if (!isSupabaseConfigured()) {
    return myReportsCache?.value ?? [];
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "expired") {
    return [];
  }

  if (!opts?.forceRefresh && myReportsCache && isFresh(myReportsCache, 60_000)) {
    return myReportsCache.value;
  }

  return dedupeRequest("fetchMySupportReports", async () => {
    const res = await fetch("/api/support-reports", { cache: "no-store" });
    if (res.status === 401) return [];
    const data = (await res.json()) as {
      ok?: boolean;
      reports?: SupportReportRecord[];
    };
    if (!res.ok || !data.ok) {
      return myReportsCache?.value ?? [];
    }
    const list = data.reports ?? [];
    myReportsCache = { value: list, fetchedAt: Date.now() };
    return list;
  });
}

export async function deleteAdminSupportReport(reportId: string): Promise<void> {
  const res = await fetch(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
    method: "DELETE",
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? "Không thể xóa báo cáo sự cố.");
  }
  if (adminReportsCache?.value) {
    adminReportsCache = {
      value: {
        ...adminReportsCache.value,
        reports: adminReportsCache.value.reports.filter((r) => r.id !== reportId),
      },
      fetchedAt: Date.now(),
    };
  }
}

function ensureAuthCacheGuard(): void {
  if (authListenerBound || typeof window === "undefined") return;
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return;
  authListenerBound = true;
  let lastUid: string | null | undefined = undefined;
  supabase.auth.onAuthStateChange((event, session) => {
    const nextUid = session?.user?.id ?? null;
    if (
      event === "SIGNED_OUT" ||
      event === "USER_UPDATED" ||
      (lastUid !== undefined && lastUid !== nextUid)
    ) {
      invalidateAllClientCaches();
    }
    lastUid = nextUid;
  });
}

// Synchronous 0ms cache readers for instant React initial state on tab switches
export function peekCachedProfile(): UserProfile | null {
  return profileCache?.value ?? null;
}

export function peekCachedShops(): ShopRecord[] | null {
  return shopsCache?.value ?? null;
}

export function peekCachedSessions(): AuditSessionRecord[] | null {
  return sessionsCache?.value ?? null;
}

export function peekCachedShopSessions(
  shopId: string
): AuditSessionRecord[] | null {
  const direct = shopSessionsCache.get(shopId)?.value;
  if (direct) return direct;
  if (sessionsCache?.value) {
    return sessionsCache.value.filter((s) => s.shopId === shopId);
  }
  return null;
}

export function peekCachedShopById(shopId: string): ShopRecord | null {
  return shopsCache?.value.find((s) => s.id === shopId) ?? null;
}

export function peekCachedShopSkuRows(shopId: string): ShopSkuCostRow[] | null {
  return shopSkuRowsCache.get(shopId)?.value ?? null;
}

export function peekCachedSessionDetail(sessionId: string): {
  session: AuditSessionRecord;
  orders: SavedOrderRecord[];
} | null {
  return sessionDetailCache.get(sessionId)?.value ?? null;
}

export function peekCachedBillingContext(): BillingPricingContext | null {
  return billingCtxCache?.value ?? null;
}

export function peekCachedAdminSnapshot(): AdminDashboardSnapshot | null {
  return adminSnapshotCache?.value ?? null;
}

export async function fetchAdminDashboardData(opts?: {
  forceRefresh?: boolean;
}): Promise<AdminDashboardSnapshot> {
  if (isSupabaseConfigured()) {
    const tabStatus = await ensureActiveTabSession();
    if (tabStatus === "expired") {
      return { stats: null, users: [] };
    }
  }

  if (!opts?.forceRefresh && adminSnapshotCache && isFresh(adminSnapshotCache)) {
    return adminSnapshotCache.value;
  }

  return dedupeRequest("fetchAdminDashboardData", async () => {
    const res = await fetch("/api/admin/users", { cache: "no-store" });
    const data = (await res.json()) as {
      ok: boolean;
      stats?: AdminStats;
      users?: AdminUserRow[];
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(
        data.error ?? "Không có quyền truy cập trang Quản trị."
      );
    }
    const snapshot: AdminDashboardSnapshot = {
      stats: data.stats ?? null,
      users: data.users ?? [],
    };
    adminSnapshotCache = { value: snapshot, fetchedAt: Date.now() };
    return snapshot;
  });
}

// ============================================================================
// Storage Helpers
// ============================================================================
function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getStorageMode(): "supabase" | "local_demo" {
  return isSupabaseConfigured() ? "supabase" : "local_demo";
}

function mapAuditSessionRow(row: Record<string, unknown>): AuditSessionRecord {
  const shopJoin = row.shops as { name?: string } | null;
  return {
    id: String(row.id),
    shopId: (row.shop_id as string | null) ?? null,
    shopName: shopJoin?.name,
    userId: String(row.user_id),
    platform: row.platform as Platform,
    fileName: String(row.file_name),
    periodStart: (row.period_start as string | null) ?? null,
    periodEnd: (row.period_end as string | null) ?? null,
    totalOrders: Number(row.total_orders ?? 0),
    completedOrders: Number(row.completed_orders ?? 0),
    returnedOrders: Number(row.returned_orders ?? 0),
    totalGmv: Number(row.total_gmv ?? 0),
    totalSellerVoucher: Number(row.total_seller_voucher ?? 0),
    totalFees: Number(row.total_fees ?? 0),
    totalAffiliateFee: Number(row.total_affiliate_fee ?? 0),
    totalShippingLoss: Number(row.total_shipping_loss ?? 0),
    totalTaxWithheld: Number(row.total_tax_withheld ?? 0),
    totalNetPayout: Number(row.total_net_payout ?? 0),
    totalCogs: Number(row.total_cogs ?? 0),
    adSpend: Number(row.ad_spend ?? 0),
    totalNetProfit: Number(row.total_net_profit ?? 0),
    flaggedOrdersCount: Number(row.flagged_orders_count ?? 0),
    potentialLeakAmount: Number(row.potential_leak_amount ?? 0),
    createdAt: String(row.created_at),
    lockedAt: (row.locked_at as string | null) ?? null,
  };
}

// ============================================================================
// Profile & Auth
// ============================================================================
export async function getCurrentProfile(opts?: {
  forceRefresh?: boolean;
}): Promise<UserProfile | null> {
  ensureAuthCacheGuard();
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const localProf = safeReadJson<UserProfile>(LOCAL_PROFILE_KEY, {
      id: "local-demo-user",
      email: "demo@soisan.vn",
      fullName: "Chủ Shop Demo (Cục bộ)",
      avatarUrl: null,
      phone: "",
      shopeeUrl: "",
      tiktokUrl: "",
      role: "superadmin",
      isBanned: false,
      planTier: "free",
      monthlyOrderLimit: PLANS.free.monthlyOrderLimit,
      agencyBrandName: "",
      planStartedAt: null,
      planExpiresAt: null,
      hasUsedFirstMonthPromo: false,
      createdAt: new Date().toISOString(),
    });
    const normalizedLocal: UserProfile = {
      ...localProf,
      avatarUrl: localProf.avatarUrl ?? null,
      phone: localProf.phone ?? "",
      shopeeUrl: localProf.shopeeUrl ?? "",
      tiktokUrl: localProf.tiktokUrl ?? "",
    };

    const evalLocal = evaluatePlanExpiry({
      planTier: normalizedLocal.planTier,
      role: normalizedLocal.role,
      planExpiresAt: normalizedLocal.planExpiresAt,
    });

    if (evalLocal.isExpired) {
      const downgraded: UserProfile = {
        ...normalizedLocal,
        planTier: "free",
        monthlyOrderLimit: PLANS.free.monthlyOrderLimit,
        planStartedAt: null,
        planExpiresAt: null,
      };
      safeWriteJson(LOCAL_PROFILE_KEY, downgraded);
      profileCache = { value: downgraded, fetchedAt: Date.now() };
      return downgraded;
    }
    profileCache = { value: normalizedLocal, fetchedAt: Date.now() };
    return normalizedLocal;
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") {
    seedGuestCaches();
    return null;
  }

  if (!opts?.forceRefresh && profileCache && isFresh(profileCache)) {
    return profileCache.value;
  }

  return dedupeRequest("getCurrentProfile", async () => {
    // Use local session read (~0.5ms) instead of extra remote auth.getUser() roundtrip;
    // PostgREST RLS still cryptographically verifies the JWT on the profiles SELECT!
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    if (!user) {
      seedGuestCaches();
      return null;
    }

    const { data, error: profErr } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    const oauthAvatar =
      (user.user_metadata?.avatar_url as string | undefined) ??
      (user.user_metadata?.picture as string | undefined) ??
      null;
    const avatarRemovedFlag = Boolean(user.user_metadata?.avatar_removed);

    if (!data) {
      // Confirm with Supabase Auth server whether this account was deleted by Admin
      const {
        data: { user: liveUser },
        error: liveAuthErr,
      } = await supabase.auth.getUser();

      if (
        liveAuthErr &&
        (isTransientAuthError(liveAuthErr) ||
          isRefreshTokenRaceError(liveAuthErr))
      ) {
        return profileCache?.value ?? null;
      }

      if (liveAuthErr || !liveUser) {
        await signOutUser({ broadcast: true });
        if (typeof window !== "undefined") {
          const curPath = window.location.pathname || "/";
          if (curPath !== "/login") {
            window.location.replace("/login?reason=account_removed");
          }
        }
        return null;
      }

      // Authenticated user exists in Auth but profile row is missing (deleted or unprovisioned)
      if (!profErr) {
        await signOutUser({ broadcast: true });
        if (typeof window !== "undefined") {
          const curPath = window.location.pathname || "/";
          if (curPath !== "/login") {
            window.location.replace("/login?reason=account_removed");
          }
        }
        return null;
      }

      // Transient network/RLS error — avoid crashing UI, do not fabricate elevated access
      return profileCache?.value ?? null;
    }

    if (data.is_banned) {
      if (
        typeof window !== "undefined" &&
        !window.location.pathname.startsWith("/banned")
      ) {
        window.location.replace("/banned");
      }
    }

    const evalCloud = evaluatePlanExpiry({
      planTier: data.plan_tier,
      role: data.role ?? "user",
      planExpiresAt: data.plan_expires_at ?? null,
    });

    // Auto-sync DB if subscription expired to the second!
    if (evalCloud.isExpired && typeof window !== "undefined") {
      void fetch("/api/subscriptions/sync-expiry", { method: "POST" })
        .then((r) => r.json())
        .then((res: { synced?: boolean }) => {
          if (res?.synced) {
            invalidateEntitlementDataCaches();
            window.dispatchEvent(new CustomEvent("soisan-entitlements-synced"));
          }
        })
        .catch(() => undefined);
    }

    const resolved: UserProfile = {
      id: data.id,
      email: data.email,
      fullName: data.full_name ?? data.email.split("@")[0],
      avatarUrl: resolveEffectiveAvatarUrl({
        profileAvatarUrl: data.avatar_url as string | null | undefined,
        oauthAvatarUrl: oauthAvatar,
        avatarRemovedFlag,
      }),
      phone: (data.phone as string | null | undefined) ?? "",
      shopeeUrl: (data.shopee_url as string | null | undefined) ?? "",
      tiktokUrl: (data.tiktok_url as string | null | undefined) ?? "",
      role: data.role ?? "user",
      isBanned: Boolean(data.is_banned),
      planTier: evalCloud.effectiveTier,
      monthlyOrderLimit:
        evalCloud.effectiveTier === "free"
          ? PLANS.free.monthlyOrderLimit
          : (data.monthly_order_limit ??
            PLANS[evalCloud.effectiveTier].monthlyOrderLimit),
      agencyBrandName: data.agency_brand_name ?? "",
      planStartedAt:
        evalCloud.effectiveTier === "free"
          ? null
          : (data.plan_started_at ?? null),
      planExpiresAt:
        evalCloud.effectiveTier === "free"
          ? null
          : (data.plan_expires_at ?? null),
      hasUsedFirstMonthPromo: Boolean(data.has_used_first_month_promo),
      hasPassword: extractAuthProviders({
        identities: user.identities,
        appMetadataProviders: user.app_metadata?.providers,
        appMetadataProvider: user.app_metadata?.provider,
        appMetadataHasPassword: user.app_metadata?.has_password,
      }).includes("email"),
      createdAt: data.created_at,
    };

    if (
      profileCache?.value &&
      (profileCache.value.planTier !== resolved.planTier ||
        profileCache.value.role !== resolved.role)
    ) {
      invalidateEntitlementDataCaches();
    }
    profileCache = { value: resolved, fetchedAt: Date.now() };
    syncClientAvatarCache(resolved.id, resolved.avatarUrl);
    return resolved;
  });
}

export async function updateAgencyBrandName(brandName: string): Promise<void> {
  const trimmed = brandName.trim();
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canWhiteLabelExport"
    )
  ) {
    throw new Error(
      "Tính năng White-label thương hiệu chỉ dành cho gói Kế toán / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const cur = await getCurrentProfile();
    if (cur) {
      const updated = { ...cur, agencyBrandName: trimmed };
      safeWriteJson(LOCAL_PROFILE_KEY, updated);
      profileCache = { value: updated, fetchedAt: Date.now() };
    }
    return;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) throw new Error("Bạn cần đăng nhập để lưu tên thương hiệu.");

  const { error } = await supabase
    .from("profiles")
    .update({ agency_brand_name: trimmed })
    .eq("id", user.id);

  if (error) {
    throw new Error(error.message);
  }

  if (profileCache?.value) {
    profileCache = {
      value: { ...profileCache.value, agencyBrandName: trimmed },
      fetchedAt: Date.now(),
    };
  }
}

export async function signOutUser(opts?: {
  broadcast?: boolean;
}): Promise<void> {
  invalidateAllClientCaches();
  clearTabSessionMarkers();

  // Wipe all user-scoped browser storage & visible auth cookies immediately to protect shared devices
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.clear();
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("soisan_")) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // Ignore storage access errors
    }

    if (typeof document !== "undefined" && document.cookie) {
      const securePart =
        window.location.protocol === "https:" ? "; Secure" : "";
      for (const rawPart of document.cookie.split(";")) {
        const eqIdx = rawPart.indexOf("=");
        if (eqIdx === -1) continue;
        const name = rawPart.slice(0, eqIdx).trim();
        if (name.startsWith("sb-") || name === FRESH_AUTH_COOKIE_NAME) {
          document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${securePart}`;
        }
      }
    }
  }

  const supabase = getSupabaseBrowserClient();
  await Promise.allSettled([
    supabase ? supabase.auth.signOut({ scope: "local" }) : Promise.resolve(),
    typeof window !== "undefined"
      ? fetch("/api/auth/signout", { method: "POST", cache: "no-store" })
      : Promise.resolve(),
  ]);

  if (opts?.broadcast !== false) {
    broadcastForceSignOut();
  }
}

// ============================================================================
// Shops & SKU Costs
// ============================================================================
function readLocalShops(): ShopRecord[] {
  if (typeof window === "undefined" && shopsCache?.value) {
    return shopsCache.value;
  }
  return safeReadJson<ShopRecord[]>(LOCAL_SHOPS_KEY, []);
}

export async function listShops(opts?: {
  forceRefresh?: boolean;
}): Promise<ShopRecord[]> {
  ensureAuthCacheGuard();
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const local = readLocalShops();
    shopsCache = { value: local, fetchedAt: Date.now() };
    return local;
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") {
    seedGuestCaches();
    return [];
  }

  if (!opts?.forceRefresh && shopsCache && isFresh(shopsCache)) {
    return shopsCache.value;
  }

  return dedupeRequest("listShops", async () => {
    const { data, error } = await supabase
      .from("shops")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (error || !data) return shopsCache?.value ?? [];
    const mapped: ShopRecord[] = data.map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      platform: row.platform,
      customColumnMap: (row.custom_column_map ?? {}) as Partial<ColumnMapping>,
      createdAt: row.created_at,
      lockedAt: (row.locked_at as string | null) ?? null,
    }));
    shopsCache = { value: mapped, fetchedAt: Date.now() };
    return mapped;
  });
}

export async function createShop(
  name: string,
  platform: Platform
): Promise<ShopRecord> {
  const validated = validateShopInput(name, platform);
  if (!validated.ok) {
    throw new ShopActionError("VALIDATION", validated.error);
  }

  const supabase = getSupabaseBrowserClient();
  let authUserId: string | null = null;
  if (supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      throw new ShopActionError(
        "UNAUTHENTICATED",
        "Bạn cần đăng nhập để tạo Shop."
      );
    }
    authUserId = session.user.id;
  }

  // Enforce maxShops tier quota (Free: 1, Pro: 5, Agency: 15)
  const [profile, existingShops] = await Promise.all([
    getCurrentProfile(),
    listShops({ forceRefresh: true }),
  ]);
  const tier = profile?.planTier ?? "free";
  const maxShops =
    profile?.role === "superadmin" ? 999 : PLANS[tier].maxShops;

  if (existingShops.length >= maxShops) {
    throw new ShopActionError(
      "PLAN_LIMIT_REACHED",
      getShopQuotaExceededMessage(tier, maxShops, existingShops.length)
    );
  }

  if (!supabase || !authUserId) {
    const shops = readLocalShops();
    const created: ShopRecord = {
      id: randomId(),
      userId: "local-demo-user",
      name: validated.name,
      platform: validated.platform,
      customColumnMap: {},
      createdAt: new Date().toISOString(),
    };
    const next = [created, ...shops];
    safeWriteJson(LOCAL_SHOPS_KEY, next);
    shopsCache = { value: next, fetchedAt: Date.now() };
    return created;
  }

  const { data, error } = await supabase
    .from("shops")
    .insert({
      user_id: authUserId,
      name: validated.name,
      platform: validated.platform,
      custom_column_map: {},
    })
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Không thể tạo Shop mới.");
  }

  const created: ShopRecord = {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    platform: data.platform,
    customColumnMap: (data.custom_column_map ?? {}) as Partial<ColumnMapping>,
    createdAt: data.created_at,
    lockedAt: (data.locked_at as string | null) ?? null,
  };

  shopsCache = {
    value: [created, ...(shopsCache?.value ?? [])],
    fetchedAt: Date.now(),
  };
  return created;
}

function syncRenamedShopAcrossSessionCaches(
  shopId: string,
  nextName: string
): void {
  const now = Date.now();
  if (sessionsCache?.value) {
    sessionsCache = {
      value: sessionsCache.value.map((s) =>
        s.shopId === shopId ? { ...s, shopName: nextName } : s
      ),
      fetchedAt: now,
    };
  }
  const cachedByShop = shopSessionsCache.get(shopId);
  if (cachedByShop?.value) {
    shopSessionsCache.set(shopId, {
      value: cachedByShop.value.map((s) =>
        s.shopId === shopId ? { ...s, shopName: nextName } : s
      ),
      fetchedAt: now,
    });
  }
  for (const [sessionId, entry] of sessionDetailCache.entries()) {
    if (entry.value.session.shopId === shopId) {
      sessionDetailCache.set(sessionId, {
        value: {
          ...entry.value,
          session: { ...entry.value.session, shopName: nextName },
        },
        fetchedAt: now,
      });
    }
  }
}

export async function updateShop(
  shopId: string,
  payload: { name: string; platform: Platform },
  opts?: { previousPlatform?: Platform }
): Promise<ShopRecord> {
  const validated = validateShopInput(payload.name, payload.platform);
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = readLocalShops();
    const existing = shops.find((s) => s.id === shopId);
    if (!existing) {
      throw new Error("Không tìm thấy gian hàng cần cập nhật.");
    }
    const platformChanged = existing.platform !== validated.platform;
    const updated: ShopRecord = {
      ...existing,
      name: validated.name,
      platform: validated.platform,
      customColumnMap: platformChanged ? {} : existing.customColumnMap,
    };
    const nextShops = shops.map((s) => (s.id === shopId ? updated : s));
    safeWriteJson(LOCAL_SHOPS_KEY, nextShops);
    shopsCache = { value: nextShops, fetchedAt: Date.now() };

    // Keep local sessions' shopName in sync immediately
    if (typeof window !== "undefined") {
      const localSessions = safeReadJson<AuditSessionRecord[]>(
        LOCAL_SESSIONS_KEY,
        []
      );
      if (localSessions.some((s) => s.shopId === shopId)) {
        safeWriteJson(
          LOCAL_SESSIONS_KEY,
          localSessions.map((s) =>
            s.shopId === shopId ? { ...s, shopName: updated.name } : s
          )
        );
      }
    }
    syncRenamedShopAcrossSessionCaches(shopId, updated.name);
    return updated;
  }

  const existing = shopsCache?.value.find((s) => s.id === shopId);
  const prevPlatform = opts?.previousPlatform ?? existing?.platform;
  const platformChanged =
    prevPlatform !== undefined && prevPlatform !== validated.platform;

  const updateFields: {
    name: string;
    platform: Platform;
    custom_column_map?: Record<string, never>;
  } = {
    name: validated.name,
    platform: validated.platform,
  };
  if (platformChanged) {
    updateFields.custom_column_map = {};
  }

  const { data, error } = await supabase
    .from("shops")
    .update(updateFields)
    .eq("id", shopId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      error?.message ?? "Không thể cập nhật thông tin gian hàng."
    );
  }

  const updated: ShopRecord = {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    platform: data.platform,
    customColumnMap: (data.custom_column_map ?? {}) as Partial<ColumnMapping>,
    createdAt: data.created_at,
    lockedAt: (data.locked_at as string | null) ?? null,
  };

  if (shopsCache?.value) {
    const existsInCache = shopsCache.value.some((s) => s.id === shopId);
    shopsCache = {
      value: existsInCache
        ? shopsCache.value.map((s) => (s.id === shopId ? updated : s))
        : [updated, ...shopsCache.value],
      fetchedAt: Date.now(),
    };
  }
  syncRenamedShopAcrossSessionCaches(shopId, updated.name);
  return updated;
}

export async function deleteShop(shopId: string): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = readLocalShops();
    const next = shops.filter((s) => s.id !== shopId);
    safeWriteJson(LOCAL_SHOPS_KEY, next);
    shopsCache = { value: next, fetchedAt: Date.now() };
    return;
  }
  const { error } = await supabase.from("shops").delete().eq("id", shopId);
  if (error) {
    throw new Error(error.message || "Không thể xóa gian hàng này.");
  }
  if (shopsCache?.value) {
    shopsCache = {
      value: shopsCache.value.filter((s) => s.id !== shopId),
      fetchedAt: Date.now(),
    };
  }
  shopSessionsCache.delete(shopId);
  shopSkuRowsCache.delete(shopId);
  shopSkuMapCache.delete(shopId);
  sessionsCache = null;
}

export async function updateShopCustomColumnMap(
  shopId: string,
  customMap: Partial<ColumnMapping>
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopColumnMap"
    )
  ) {
    throw new Error(
      "Lưu mẫu ánh xạ cột Excel riêng cho từng gian hàng là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = readLocalShops();
    const next = shops.map((s) =>
      s.id === shopId ? { ...s, customColumnMap: customMap } : s
    );
    safeWriteJson(LOCAL_SHOPS_KEY, next);
    shopsCache = { value: next, fetchedAt: Date.now() };
    return;
  }

  const { error } = await supabase
    .from("shops")
    .update({ custom_column_map: customMap })
    .eq("id", shopId);

  if (error) {
    throw new Error(`Không thể lưu mẫu cột cho gian hàng: ${error.message}`);
  }

  if (shopsCache?.value) {
    shopsCache = {
      value: shopsCache.value.map((s) =>
        s.id === shopId ? { ...s, customColumnMap: customMap } : s
      ),
      fetchedAt: Date.now(),
    };
  }
}

export async function getShopById(shopId: string): Promise<ShopRecord | null> {
  const cached = shopsCache?.value.find((s) => s.id === shopId);
  if (cached) return cached;

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const shops = safeReadJson<ShopRecord[]>(LOCAL_SHOPS_KEY, []);
    return shops.find((s) => s.id === shopId) ?? null;
  }

  return dedupeRequest(`getShopById:${shopId}`, async () => {
    const { data, error } = await supabase
      .from("shops")
      .select("*")
      .eq("id", shopId)
      .single();

    if (error || !data) return null;
    return {
      id: data.id,
      userId: data.user_id,
      name: data.name,
      platform: data.platform,
      customColumnMap: (data.custom_column_map ?? {}) as Partial<ColumnMapping>,
      createdAt: data.created_at,
      lockedAt: (data.locked_at as string | null) ?? null,
    };
  });
}

export async function listShopSkuCostRows(
  shopId: string,
  opts?: { forceRefresh?: boolean }
): Promise<ShopSkuCostRow[]> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopSkuCogs"
    )
  ) {
    return [];
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const map = safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
    const names = safeReadJson<Record<string, string>>(
      `${LOCAL_SKU_PREFIX}names_${shopId}`,
      {}
    );
    return Object.entries(map)
      .map(([skuCode, costPrice]) => ({
        skuCode,
        productName: names[skuCode] ?? skuCode,
        costPrice,
        updatedAt: new Date().toISOString(),
      }))
      .sort((a, b) => a.skuCode.localeCompare(b.skuCode));
  }

  const cached = shopSkuRowsCache.get(shopId);
  if (!opts?.forceRefresh && cached && isFresh(cached)) {
    return cached.value;
  }

  return dedupeRequest(`listShopSkuCostRows:${shopId}`, async () => {
    const { data, error } = await fetchAllSupabasePages((from, to) =>
      supabase
        .from("sku_costs")
        .select("sku_code, product_name, cost_price, updated_at")
        .eq("shop_id", shopId)
        .order("sku_code", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );

    if (error) return cached?.value ?? [];
    const rows = data.map((row) => ({
      skuCode: row.sku_code,
      productName: row.product_name ?? row.sku_code,
      costPrice: Number(row.cost_price),
      updatedAt: row.updated_at,
    }));
    shopSkuRowsCache.set(shopId, { value: rows, fetchedAt: Date.now() });

    const map: Record<string, number> = {};
    for (const r of rows) map[r.skuCode] = r.costPrice;
    shopSkuMapCache.set(shopId, { value: map, fetchedAt: Date.now() });

    return rows;
  });
}

export async function deleteShopSkuCost(
  shopId: string,
  skuCode: string
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopSkuCogs"
    )
  ) {
    throw new Error(
      "Quản lý Bảng giá vốn SKU riêng cho từng gian hàng là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const map = safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
    delete map[skuCode];
    safeWriteJson(`${LOCAL_SKU_PREFIX}${shopId}`, map);
    return;
  }

  const { error } = await supabase
    .from("sku_costs")
    .delete()
    .eq("shop_id", shopId)
    .eq("sku_code", skuCode);
  if (error) {
    throw new Error(error.message || "Không thể xóa giá vốn SKU này.");
  }

  shopSkuRowsCache.delete(shopId);
  shopSkuMapCache.delete(shopId);
}

export async function getShopSkuCosts(
  shopId: string
): Promise<Record<string, number>> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopSkuCogs"
    )
  ) {
    return {};
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
  }

  const cached = shopSkuMapCache.get(shopId);
  if (cached && isFresh(cached)) {
    return cached.value;
  }

  return dedupeRequest(`getShopSkuCosts:${shopId}`, async () => {
    const { data, error } = await fetchAllSupabasePages((from, to) =>
      supabase
        .from("sku_costs")
        .select("sku_code, cost_price")
        .eq("shop_id", shopId)
        .order("sku_code", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );

    if (error) return cached?.value ?? {};
    const map: Record<string, number> = {};
    for (const row of data) {
      map[row.sku_code] = Number(row.cost_price);
    }
    shopSkuMapCache.set(shopId, { value: map, fetchedAt: Date.now() });
    return map;
  });
}

export async function upsertShopSkuCosts(
  shopId: string,
  costs: Record<string, number>,
  productNames?: Record<string, string>
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canSaveShopSkuCogs"
    )
  ) {
    throw new Error(
      "Lưu Bảng giá vốn SKU riêng cho từng gian hàng là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const existing = safeReadJson<Record<string, number>>(
      `${LOCAL_SKU_PREFIX}${shopId}`,
      {}
    );
    safeWriteJson(`${LOCAL_SKU_PREFIX}${shopId}`, { ...existing, ...costs });
    if (productNames) {
      const existingNames = safeReadJson<Record<string, string>>(
        `${LOCAL_SKU_PREFIX}names_${shopId}`,
        {}
      );
      safeWriteJson(`${LOCAL_SKU_PREFIX}names_${shopId}`, {
        ...existingNames,
        ...productNames,
      });
    }
    return;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) return;

  const entries = Object.entries(costs).map(([skuCode, costPrice]) => ({
    shop_id: shopId,
    user_id: user.id,
    sku_code: skuCode,
    product_name: productNames?.[skuCode] ?? skuCode,
    cost_price: costPrice,
    updated_at: new Date().toISOString(),
  }));

  if (entries.length === 0) return;
  for (const batch of chunkArray(entries, 500)) {
    const { error } = await supabase
      .from("sku_costs")
      .upsert(batch, { onConflict: "shop_id,sku_code" });
    if (error) {
      throw new Error(error.message || "Không thể lưu bảng giá vốn SKU.");
    }
  }

  shopSkuRowsCache.delete(shopId);
  shopSkuMapCache.delete(shopId);
}

// ============================================================================
// Audit Sessions & Orders
// ============================================================================
export async function saveAuditSession(params: {
  shopId: string | null;
  shopName?: string;
  fileName: string;
  result: ReconciliationResult;
}): Promise<AuditSessionRecord> {
  const { shopId, shopName, fileName, result } = params;
  const { summary, orders } = result;

  // Enforce maxSavedSessions quota (Free: 2, Pro/Agency: unlimited)
  const [profile, existingSessions] = await Promise.all([
    getCurrentProfile(),
    listAuditSessions({ forceRefresh: true }),
  ]);
  const tier = profile?.planTier ?? "free";
  const maxSaved =
    profile?.role === "superadmin" ? 999999 : PLANS[tier].maxSavedSessions;
  if (existingSessions.length >= maxSaved) {
    if (existingSessions.length > maxSaved) {
      throw new Error(
        `Tài khoản đang lưu ${existingSessions.length} kỳ đối soát (vượt giới hạn ${maxSaved} kỳ của gói ${PLANS[tier].name}). Vui lòng nâng cấp gói Pro / Agency để mở khóa không giới hạn hoặc xóa bớt kỳ cũ trong Lịch sử.`
      );
    }
    throw new Error(
      `Gói ${PLANS[tier].name} chỉ lưu tối đa ${maxSaved} kỳ lịch sử đối soát. Vui lòng xóa kỳ cũ hoặc nâng cấp gói Pro để lưu không giới hạn.`
    );
  }

  const supabase = getSupabaseBrowserClient();

  if (!supabase) {
    const id = randomId();
    const record: AuditSessionRecord = {
      id,
      shopId,
      shopName,
      userId: "local-demo-user",
      platform: summary.platform,
      fileName,
      periodStart: summary.periodStart || null,
      periodEnd: summary.periodEnd || null,
      totalOrders: summary.totalOrders,
      completedOrders: summary.completedOrders,
      returnedOrders: summary.returnedOrders,
      totalGmv: summary.totalGmv,
      totalSellerVoucher: summary.totalSellerVoucher,
      totalFees: summary.totalPlatformFees,
      totalAffiliateFee: summary.totalAffiliateFee,
      totalShippingLoss: summary.totalShippingLoss,
      totalTaxWithheld: summary.totalTaxWithheld,
      totalNetPayout: summary.totalNetPayout,
      totalCogs: summary.totalCogs,
      adSpend: summary.adSpend,
      totalNetProfit: summary.totalNetProfit,
      flaggedOrdersCount: summary.flaggedOrdersCount,
      potentialLeakAmount: summary.potentialLeakAmount,
      createdAt: new Date().toISOString(),
    };

    const existing = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    const next = [record, ...existing];
    safeWriteJson(LOCAL_SESSIONS_KEY, next);
    sessionsCache = { value: next, fetchedAt: Date.now() };

    const savedOrders: SavedOrderRecord[] = orders.map((o) => ({
      id: randomId(),
      sessionId: id,
      orderId: o.orderId,
      skuCode: o.skuCode,
      productName: o.productName,
      quantity: o.quantity,
      orderStatus: o.orderStatus,
      rawStatus: o.rawStatus,
      orderDate: o.orderDate,
      completedDate: o.completedDate || "",
      settlementDate: o.settlementDate,
      gmv: o.gmv,
      sellerVoucher: o.sellerVoucher,
      sellerCoinCashback: o.sellerCoinCashback,
      returnFee: o.returnFee,
      platformSubsidy: o.platformSubsidy,
      platformFeeFixed: o.platformFeeFixed,
      platformFeePayment: o.platformFeePayment,
      platformFeeService: o.platformFeeService,
      platformFeeInfra: o.platformFeeInfra,
      totalPlatformFees: o.totalPlatformFees,
      affiliateFee: o.affiliateFee,
      shippingDiff: o.shippingDiff,
      taxWithheld: o.taxWithheld,
      netPayout: o.netPayout,
      cogs: o.totalCogs,
      netProfit: o.netProfit,
      flags: o.flags,
      estimatedLeakAmount: o.estimatedLeakAmount,
      ticketStatus: "open",
    }));
    safeWriteJson(`${LOCAL_ORDERS_PREFIX}${id}`, savedOrders);
    sessionDetailCache.set(id, {
      value: { session: record, orders: savedOrders },
      fetchedAt: Date.now(),
    });
    return record;
  }

  const {
    data: { session: authSession },
  } = await supabase.auth.getSession();
  const user = authSession?.user;
  if (!user)
    throw new Error("Vui lòng đăng nhập để lưu phiên đối soát lên Cloud.");

  const { data: sessionRow, error: sessionErr } = await supabase
    .from("audit_sessions")
    .insert({
      shop_id: shopId,
      user_id: user.id,
      platform: summary.platform,
      file_name: fileName,
      period_start: summary.periodStart || null,
      period_end: summary.periodEnd || null,
      total_orders: summary.totalOrders,
      completed_orders: summary.completedOrders,
      returned_orders: summary.returnedOrders,
      total_gmv: summary.totalGmv,
      total_seller_voucher: summary.totalSellerVoucher,
      total_fees: summary.totalPlatformFees,
      total_affiliate_fee: summary.totalAffiliateFee,
      total_shipping_loss: summary.totalShippingLoss,
      total_tax_withheld: summary.totalTaxWithheld,
      total_net_payout: summary.totalNetPayout,
      total_cogs: summary.totalCogs,
      ad_spend: summary.adSpend,
      total_net_profit: summary.totalNetProfit,
      flagged_orders_count: summary.flaggedOrdersCount,
      potential_leak_amount: summary.potentialLeakAmount,
    })
    .select()
    .single();

  if (sessionErr || !sessionRow) {
    throw new Error(sessionErr?.message ?? "Không thể lưu phiên đối soát.");
  }

  // Batch insert orders in chunks of 500 to keep payload well within Postgres limits.
  // Includes Migration 013 extended fields with graceful fallback if Migration 013 is not yet applied.
  const chunkSize = 500;
  let useExtendedOrderCols = true;
  for (let i = 0; i < orders.length; i += chunkSize) {
    const slice = orders.slice(i, i + chunkSize);
    const buildBatch = (includeExtended: boolean) =>
      slice.map((o) => ({
        session_id: sessionRow.id,
        user_id: user.id,
        order_id: o.orderId,
        sku_code: o.skuCode,
        product_name: o.productName,
        quantity: o.quantity,
        order_status: o.orderStatus,
        raw_status: o.rawStatus,
        order_date: o.orderDate || null,
        ...(includeExtended
          ? {
              completed_date: o.completedDate || null,
              seller_coin_cashback: o.sellerCoinCashback,
              return_fee: o.returnFee,
              platform_subsidy: o.platformSubsidy,
            }
          : {}),
        settlement_date: o.settlementDate || null,
        gmv: o.gmv,
        seller_voucher: o.sellerVoucher,
        platform_fee_fixed: o.platformFeeFixed,
        platform_fee_payment: o.platformFeePayment,
        platform_fee_service: o.platformFeeService,
        platform_fee_infra: o.platformFeeInfra,
        total_platform_fees: o.totalPlatformFees,
        affiliate_fee: o.affiliateFee,
        shipping_diff: o.shippingDiff,
        tax_withheld: o.taxWithheld,
        net_payout: o.netPayout,
        cogs: o.totalCogs,
        net_profit: o.netProfit,
        flags: o.flags,
        estimated_leak_amount: o.estimatedLeakAmount,
        ticket_status: "open",
      }));

    let { error: orderErr } = await supabase
      .from("reconciled_orders")
      .insert(buildBatch(useExtendedOrderCols));

    if (
      orderErr &&
      useExtendedOrderCols &&
      (orderErr.code === "42703" ||
        orderErr.code === "PGRST204" ||
        /completed_date|seller_coin_cashback|return_fee|platform_subsidy/i.test(
          orderErr.message
        ))
    ) {
      useExtendedOrderCols = false;
      const retry = await supabase
        .from("reconciled_orders")
        .insert(buildBatch(false));
      orderErr = retry.error;
    }

    if (orderErr) {
      throw new Error(`Lỗi lưu chi tiết đơn hàng: ${orderErr.message}`);
    }
  }

  const createdRecord: AuditSessionRecord = {
    id: sessionRow.id,
    shopId: sessionRow.shop_id,
    shopName,
    userId: sessionRow.user_id,
    platform: sessionRow.platform,
    fileName: sessionRow.file_name,
    periodStart: sessionRow.period_start,
    periodEnd: sessionRow.period_end,
    totalOrders: sessionRow.total_orders,
    completedOrders: sessionRow.completed_orders,
    returnedOrders: sessionRow.returned_orders,
    totalGmv: Number(sessionRow.total_gmv),
    totalSellerVoucher: Number(sessionRow.total_seller_voucher),
    totalFees: Number(sessionRow.total_fees),
    totalAffiliateFee: Number(sessionRow.total_affiliate_fee),
    totalShippingLoss: Number(sessionRow.total_shipping_loss),
    totalTaxWithheld: Number(sessionRow.total_tax_withheld),
    totalNetPayout: Number(sessionRow.total_net_payout),
    totalCogs: Number(sessionRow.total_cogs),
    adSpend: Number(sessionRow.ad_spend),
    totalNetProfit: Number(sessionRow.total_net_profit),
    flaggedOrdersCount: sessionRow.flagged_orders_count,
    potentialLeakAmount: Number(sessionRow.potential_leak_amount),
    createdAt: sessionRow.created_at,
    lockedAt: (sessionRow.locked_at as string | null) ?? null,
  };

  if (sessionsCache?.value) {
    sessionsCache = {
      value: [createdRecord, ...sessionsCache.value],
      fetchedAt: Date.now(),
    };
  }
  if (shopId) {
    shopSessionsCache.delete(shopId);
  }
  dashboardClaimAlertsCache = null;

  return createdRecord;
}

export async function listAuditSessions(opts?: {
  forceRefresh?: boolean;
  limit?: number;
}): Promise<AuditSessionRecord[]> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const local = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    sessionsCache = { value: local, fetchedAt: Date.now() };
    return local;
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") {
    seedGuestCaches();
    return [];
  }

  if (!opts?.forceRefresh && sessionsCache && isFresh(sessionsCache)) {
    return sessionsCache.value;
  }

  const limit = opts?.limit ?? 200;
  return dedupeRequest(`listAuditSessions:${limit}`, async () => {
    const { data, error } = await supabase
      .from("audit_sessions")
      .select("*, shops(name)")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);

    if (error || !data) return sessionsCache?.value ?? [];
    const mapped = data.map((row) =>
      mapAuditSessionRow(row as Record<string, unknown>)
    );
    sessionsCache = { value: mapped, fetchedAt: Date.now() };
    return mapped;
  });
}

/**
 * Targeted query filtering directly by shop_id in Postgres (uses idx_audit_sessions_shop_created).
 */
export async function listAuditSessionsByShop(
  shopId: string,
  opts?: { forceRefresh?: boolean }
): Promise<AuditSessionRecord[]> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const all =
      typeof window === "undefined" && sessionsCache?.value
        ? sessionsCache.value
        : safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    return all.filter((s) => s.shopId === shopId);
  }

  const cached = shopSessionsCache.get(shopId);
  if (!opts?.forceRefresh && cached && isFresh(cached)) {
    return cached.value;
  }

  return dedupeRequest(`listAuditSessionsByShop:${shopId}`, async () => {
    const { data, error } = await supabase
      .from("audit_sessions")
      .select("*, shops(name)")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(200);

    if (error || !data) return cached?.value ?? [];
    const mapped = data.map((row) =>
      mapAuditSessionRow(row as Record<string, unknown>)
    );
    shopSessionsCache.set(shopId, { value: mapped, fetchedAt: Date.now() });
    return mapped;
  });
}

export async function deleteAuditSession(sessionId: string): Promise<void> {
  return deleteAuditSessions([sessionId]);
}

export async function deleteAuditSessions(
  sessionIds: string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(sessionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const idSet = new Set(uniqueIds);
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const sessions = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    const next = sessions.filter((s) => !idSet.has(s.id));
    safeWriteJson(LOCAL_SESSIONS_KEY, next);
    sessionsCache = { value: next, fetchedAt: Date.now() };
    recoveredStatsCache = null;
    dashboardClaimAlertsCache = null;
    for (const id of uniqueIds) {
      sessionDetailCache.delete(id);
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(`${LOCAL_ORDERS_PREFIX}${id}`);
      }
    }
    return;
  }

  const { error } = await supabase
    .from("audit_sessions")
    .delete()
    .in("id", uniqueIds);
  if (error) {
    throw new Error(error.message ?? "Không thể xóa phiên đối soát đã chọn.");
  }

  if (sessionsCache?.value) {
    sessionsCache = {
      value: sessionsCache.value.filter((s) => !idSet.has(s.id)),
      fetchedAt: Date.now(),
    };
  }
  for (const [k, entry] of shopSessionsCache.entries()) {
    shopSessionsCache.set(k, {
      value: entry.value.filter((s) => !idSet.has(s.id)),
      fetchedAt: entry.fetchedAt,
    });
  }
  for (const id of uniqueIds) {
    sessionDetailCache.delete(id);
    freeCappedSliceCache.delete(id);
  }
  recoveredStatsCache = null;
  dashboardClaimAlertsCache = null;
}

export function peekCachedFreeCappedSummaries(
  sessions: readonly AuditSessionRecord[]
): Record<string, FreeCappedSessionSliceSummary> {
  const out: Record<string, FreeCappedSessionSliceSummary> = {};
  for (const s of sessions) {
    const entry = freeCappedSliceCache.get(s.id);
    if (entry && isFresh(entry)) {
      out[s.id] = entry.value;
    }
  }
  return out;
}

/**
 * Loads exact 50-order Free slice summaries (`ORDER BY id ASC LIMIT 50`, enforced by Postgres RLS)
 * for unlocked Free sessions whose original `totalOrders > 50` (at most 2 unlocked sessions on Free, <= 100 rows total).
 */
export async function fetchFreeCappedSessionSummaries(
  unlockedSessions: readonly AuditSessionRecord[],
  opts?: { forceRefresh?: boolean }
): Promise<Record<string, FreeCappedSessionSliceSummary>> {
  const cap = PLANS.free.monthlyOrderLimit;
  const targets = unlockedSessions.filter((s) => s.totalOrders > cap);
  if (targets.length === 0) return {};

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const out: Record<string, FreeCappedSessionSliceSummary> = {};
    for (const s of targets) {
      const orders = safeReadJson<SavedOrderRecord[]>(
        `${LOCAL_ORDERS_PREFIX}${s.id}`,
        []
      );
      const slice = summarizeCappedOrderSlice({
        session: s,
        orders,
        maxOrders: cap,
      });
      freeCappedSliceCache.set(s.id, { value: slice, fetchedAt: Date.now() });
      out[s.id] = slice;
    }
    return out;
  }

  const out: Record<string, FreeCappedSessionSliceSummary> = {};
  const missing: AuditSessionRecord[] = [];
  for (const s of targets) {
    const cached = freeCappedSliceCache.get(s.id);
    if (!opts?.forceRefresh && cached && isFresh(cached)) {
      out[s.id] = cached.value;
    } else {
      missing.push(s);
    }
  }

  if (missing.length === 0) return out;

  const key = `fetchFreeCappedSessionSummaries:${missing.map((s) => s.id).sort().join(",")}`;
  const fetched = await dedupeRequest(key, async () => {
    const missingIds = missing.map((s) => s.id);
    const { data, error } = await fetchAllSupabasePages((from, to) =>
      supabase
        .from("reconciled_orders")
        .select(
          "id, session_id, order_status, gmv, net_payout, cogs, flags, estimated_leak_amount"
        )
        .in("session_id", missingIds)
        .order("id", { ascending: true })
        .range(from, to)
    );

    if (error) {
      return {} as Record<string, FreeCappedSessionSliceSummary>;
    }

    const grouped = new Map<string, SavedOrderRecord[]>();
    for (const r of data) {
      const sid = String(r.session_id ?? "");
      if (!sid) continue;
      let arr = grouped.get(sid);
      if (!arr) {
        arr = [];
        grouped.set(sid, arr);
      }
      arr.push({
        id: String(r.id),
        sessionId: sid,
        orderId: "",
        skuCode: "",
        productName: "",
        quantity: 1,
        orderStatus: r.order_status,
        rawStatus: "",
        orderDate: "",
        settlementDate: "",
        gmv: Number(r.gmv ?? 0),
        sellerVoucher: 0,
        platformFeeFixed: 0,
        platformFeePayment: 0,
        platformFeeService: 0,
        platformFeeInfra: 0,
        totalPlatformFees: 0,
        affiliateFee: 0,
        shippingDiff: 0,
        taxWithheld: 0,
        netPayout: Number(r.net_payout ?? 0),
        cogs: Number(r.cogs ?? 0),
        netProfit: 0,
        flags: Array.isArray(r.flags) ? r.flags : [],
        estimatedLeakAmount: Number(r.estimated_leak_amount ?? 0),
        ticketStatus: "open",
      });
    }

    const computed: Record<string, FreeCappedSessionSliceSummary> = {};
    const now = Date.now();
    for (const s of missing) {
      const slice = summarizeCappedOrderSlice({
        session: s,
        orders: grouped.get(s.id) ?? [],
        maxOrders: cap,
      });
      freeCappedSliceCache.set(s.id, { value: slice, fetchedAt: now });
      computed[s.id] = slice;
    }
    return computed;
  });

  return { ...out, ...fetched };
}

function syncRenamedSessionAcrossCaches(
  sessionId: string,
  nextFileName: string
): void {
  const now = Date.now();
  if (sessionsCache?.value) {
    sessionsCache = {
      value: sessionsCache.value.map((s) =>
        s.id === sessionId ? { ...s, fileName: nextFileName } : s
      ),
      fetchedAt: now,
    };
  }
  for (const [k, entry] of shopSessionsCache.entries()) {
    shopSessionsCache.set(k, {
      value: entry.value.map((s) =>
        s.id === sessionId ? { ...s, fileName: nextFileName } : s
      ),
      fetchedAt: now,
    });
  }
  const cachedDetail = sessionDetailCache.get(sessionId);
  if (cachedDetail) {
    sessionDetailCache.set(sessionId, {
      value: {
        ...cachedDetail.value,
        session: { ...cachedDetail.value.session, fileName: nextFileName },
      },
      fetchedAt: now,
    });
  }
}

export async function renameAuditSession(
  sessionId: string,
  rawName: string
): Promise<AuditSessionRecord> {
  const validated = validateSessionRename(rawName);
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const sessions = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) {
      throw new Error("Không tìm thấy phiên đối soát cần đổi tên.");
    }
    const updated: AuditSessionRecord = {
      ...target,
      fileName: validated.value,
    };
    const next = sessions.map((s) => (s.id === sessionId ? updated : s));
    safeWriteJson(LOCAL_SESSIONS_KEY, next);
    syncRenamedSessionAcrossCaches(sessionId, validated.value);
    return updated;
  }

  const { data, error } = await supabase
    .from("audit_sessions")
    .update({ file_name: validated.value })
    .eq("id", sessionId)
    .select("*, shops(name)")
    .single();

  if (error || !data) {
    throw new Error(
      error?.message ?? "Không thể cập nhật tên phiên đối soát."
    );
  }

  const mapped = mapAuditSessionRow(data as Record<string, unknown>);
  syncRenamedSessionAcrossCaches(sessionId, mapped.fileName);
  return mapped;
}

export function peekCachedRecoveredStats(): RecoveredTicketStats | null {
  return recoveredStatsCache?.value ?? null;
}

export async function fetchRecoveredTicketStats(opts?: {
  forceRefresh?: boolean;
}): Promise<RecoveredTicketStats> {
  const empty: RecoveredTicketStats = {
    totalAmount: 0,
    totalCount: 0,
    bySessionId: {},
  };

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const localSessions = safeReadJson<AuditSessionRecord[]>(
      LOCAL_SESSIONS_KEY,
      []
    );
    const bySessionId: Record<string, { amount: number; count: number }> = {};
    let totalAmount = 0;
    let totalCount = 0;

    for (const s of localSessions) {
      const orders = safeReadJson<SavedOrderRecord[]>(
        `${LOCAL_ORDERS_PREFIX}${s.id}`,
        []
      );
      for (const o of orders) {
        if (o.ticketStatus === "refunded") {
          const amt = Number(o.estimatedLeakAmount) || 0;
          if (!bySessionId[s.id]) bySessionId[s.id] = { amount: 0, count: 0 };
          bySessionId[s.id].amount += amt;
          bySessionId[s.id].count += 1;
          totalAmount += amt;
          totalCount += 1;
        }
      }
    }

    const res: RecoveredTicketStats = { totalAmount, totalCount, bySessionId };
    recoveredStatsCache = { value: res, fetchedAt: Date.now() };
    return res;
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") {
    seedGuestCaches();
    return empty;
  }

  if (!opts?.forceRefresh && recoveredStatsCache && isFresh(recoveredStatsCache)) {
    return recoveredStatsCache.value;
  }

  return dedupeRequest("fetchRecoveredTicketStats", async () => {
    const { data, error } = await fetchAllSupabasePages((from, to) =>
      supabase
        .from("reconciled_orders")
        .select("session_id, estimated_leak_amount")
        .eq("ticket_status", "refunded")
        .order("id", { ascending: true })
        .range(from, to)
    );

    if (error) {
      return recoveredStatsCache?.value ?? empty;
    }

    const bySessionId: Record<string, { amount: number; count: number }> = {};
    let totalAmount = 0;
    let totalCount = 0;

    for (const row of data) {
      const sid = String(row.session_id ?? "");
      const amt = Number(row.estimated_leak_amount ?? 0);
      if (sid) {
        if (!bySessionId[sid]) bySessionId[sid] = { amount: 0, count: 0 };
        bySessionId[sid].amount += amt;
        bySessionId[sid].count += 1;
      }
      totalAmount += amt;
      totalCount += 1;
    }

    const res: RecoveredTicketStats = { totalAmount, totalCount, bySessionId };
    recoveredStatsCache = { value: res, fetchedAt: Date.now() };
    return res;
  });
}

export function peekCachedDashboardClaimAlerts(): DashboardClaimDeadlineAlerts | null {
  return dashboardClaimAlertsCache?.value ?? null;
}

/**
 * Single lightweight query across open flagged orders to power the
 * Dashboard 7-day Claim Deadline ("Đua hạn 7 ngày") alert banner.
 */
export async function fetchDashboardClaimDeadlineAlerts(opts?: {
  forceRefresh?: boolean;
  windowDays?: number;
}): Promise<DashboardClaimDeadlineAlerts> {
  const windowDays = opts?.windowDays ?? DEFAULT_CLAIM_WINDOW_DAYS;
  const empty: DashboardClaimDeadlineAlerts = {
    windowDays,
    totalUrgentCount: 0,
    totalSoonCount: 0,
    totalActiveCount: 0,
    totalActiveAmount: 0,
    nearestDaysRemaining: null,
    bySession: [],
    bySessionId: {},
  };

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const localSessions = safeReadJson<AuditSessionRecord[]>(
      LOCAL_SESSIONS_KEY,
      []
    );
    const rows: DashboardDeadlineOrderRow[] = [];
    for (const s of localSessions) {
      const orders = safeReadJson<SavedOrderRecord[]>(
        `${LOCAL_ORDERS_PREFIX}${s.id}`,
        []
      );
      for (const o of orders) {
        if (o.ticketStatus !== "open" || (Number(o.estimatedLeakAmount) || 0) <= 0) {
          continue;
        }
        rows.push({
          sessionId: s.id,
          orderId: o.orderId,
          orderDate: o.orderDate,
          completedDate: o.completedDate,
          settlementDate: o.settlementDate,
          flags: o.flags,
          estimatedLeakAmount: Number(o.estimatedLeakAmount) || 0,
          ticketStatus: o.ticketStatus,
        });
      }
    }
    const res = summarizeDashboardClaimAlerts(rows, { windowDays });
    dashboardClaimAlertsCache = { value: res, fetchedAt: Date.now() };
    return res;
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") {
    seedGuestCaches();
    return empty;
  }

  if (
    !opts?.forceRefresh &&
    dashboardClaimAlertsCache &&
    dashboardClaimAlertsCache.value.windowDays === windowDays &&
    isFresh(dashboardClaimAlertsCache)
  ) {
    return dashboardClaimAlertsCache.value;
  }

  return dedupeRequest(`fetchDashboardClaimDeadlineAlerts:${windowDays}`, async () => {
    const primaryOrFilter = buildClaimDeadlinePostgrestOrFilter({
      windowDays,
      includeCompletedDate: true,
    });
    const primary = await fetchAllSupabasePages((from, to) =>
      supabase
        .from("reconciled_orders")
        .select(
          "session_id, order_id, order_date, completed_date, settlement_date, flags, estimated_leak_amount, ticket_status"
        )
        .eq("ticket_status", "open")
        .gt("estimated_leak_amount", 0)
        .or(primaryOrFilter)
        .order("id", { ascending: true })
        .range(from, to)
    );

    let rowsRaw: Record<string, unknown>[] = primary.data as Record<
      string,
      unknown
    >[];
    let err = primary.error;

    if (err && /completed_date/i.test(err.message ?? "")) {
      const fallbackOrFilter = buildClaimDeadlinePostgrestOrFilter({
        windowDays,
        includeCompletedDate: false,
      });
      const retry = await fetchAllSupabasePages((from, to) =>
        supabase
          .from("reconciled_orders")
          .select(
            "session_id, order_id, order_date, settlement_date, flags, estimated_leak_amount, ticket_status"
          )
          .eq("ticket_status", "open")
          .gt("estimated_leak_amount", 0)
          .or(fallbackOrFilter)
          .order("id", { ascending: true })
          .range(from, to)
      );
      rowsRaw = retry.data as Record<string, unknown>[];
      err = retry.error;
    }

    if (err) {
      return dashboardClaimAlertsCache?.value ?? empty;
    }

    const mapped: DashboardDeadlineOrderRow[] = rowsRaw.map((row) => ({
      sessionId: String(row.session_id ?? ""),
      orderId: String(row.order_id ?? ""),
      orderDate: (row.order_date as string | null | undefined) ?? null,
      completedDate: (row.completed_date as string | null | undefined) ?? null,
      settlementDate: (row.settlement_date as string | null | undefined) ?? null,
      flags: Array.isArray(row.flags) ? (row.flags as { code: string }[]) : [],
      estimatedLeakAmount: Number(row.estimated_leak_amount ?? 0),
      ticketStatus:
        (row.ticket_status as TicketStatus | undefined) ?? "open",
    }));

    const res = summarizeDashboardClaimAlerts(mapped, { windowDays });
    dashboardClaimAlertsCache = { value: res, fetchedAt: Date.now() };
    return res;
  });
}

export async function getAuditSessionDetail(
  sessionId: string,
  opts?: { forceRefresh?: boolean }
): Promise<{
  session: AuditSessionRecord;
  orders: SavedOrderRecord[];
} | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const sessions = safeReadJson<AuditSessionRecord[]>(LOCAL_SESSIONS_KEY, []);
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return null;
    const orders = safeReadJson<SavedOrderRecord[]>(
      `${LOCAL_ORDERS_PREFIX}${sessionId}`,
      []
    );
    return { session, orders };
  }

  const cached = sessionDetailCache.get(sessionId);
  if (!opts?.forceRefresh && cached && isFresh(cached)) {
    return cached.value;
  }

  return dedupeRequest(`getAuditSessionDetail:${sessionId}`, async () => {
    const [sessionRes, ordersRes] = await Promise.all([
      supabase
        .from("audit_sessions")
        .select("*, shops(name)")
        .eq("id", sessionId)
        .single(),
      fetchAllSupabasePages((from, to) =>
        supabase
          .from("reconciled_orders")
          .select("*")
          .eq("session_id", sessionId)
          .order("estimated_leak_amount", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to)
      ),
    ]);

    const sessionRow = sessionRes.data;
    if (sessionRes.error || !sessionRow) return null;
    if (ordersRes.error) {
      console.error(
        "[getAuditSessionDetail] orders fetch error:",
        ordersRes.error.message
      );
    }

    const session = mapAuditSessionRow(sessionRow as Record<string, unknown>);
    const orders: SavedOrderRecord[] = ordersRes.data.map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      orderId: r.order_id,
      skuCode: r.sku_code,
      productName: r.product_name ?? r.sku_code,
      quantity: r.quantity,
      orderStatus: r.order_status,
      rawStatus: r.raw_status ?? "Hoàn thành",
      orderDate: r.order_date ?? "",
      completedDate: r.completed_date ?? "",
      settlementDate: r.settlement_date ?? "",
      gmv: Number(r.gmv),
      sellerVoucher: Number(r.seller_voucher),
      sellerCoinCashback: Number(r.seller_coin_cashback ?? 0),
      returnFee: Number(r.return_fee ?? 0),
      platformSubsidy: Number(r.platform_subsidy ?? 0),
      platformFeeFixed: Number(r.platform_fee_fixed),
      platformFeePayment: Number(r.platform_fee_payment),
      platformFeeService: Number(r.platform_fee_service),
      platformFeeInfra: Number(r.platform_fee_infra),
      totalPlatformFees: Number(r.total_platform_fees),
      affiliateFee: Number(r.affiliate_fee),
      shippingDiff: Number(r.shipping_diff),
      taxWithheld: Number(r.tax_withheld),
      netPayout: Number(r.net_payout),
      cogs: Number(r.cogs),
      netProfit: Number(r.net_profit),
      flags: Array.isArray(r.flags) ? r.flags : [],
      estimatedLeakAmount: Number(r.estimated_leak_amount),
      ticketStatus: r.ticket_status ?? "open",
    }));

    const detail = { session, orders };
    sessionDetailCache.set(sessionId, { value: detail, fetchedAt: Date.now() });
    return detail;
  });
}

export async function updateOrderTicketStatus(
  sessionId: string,
  orderRowId: string,
  ticketStatus: TicketStatus
): Promise<void> {
  const profile = await getCurrentProfile();
  if (
    !canAccessPlanFeature(
      profile?.planTier,
      profile?.role,
      "canTrackTicketStatus"
    )
  ) {
    throw new Error(
      "Theo dõi tiến độ Ticket hoàn tiền là tính năng của gói Pro / Agency."
    );
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const orders = safeReadJson<SavedOrderRecord[]>(
      `${LOCAL_ORDERS_PREFIX}${sessionId}`,
      []
    );
    const updated = orders.map((o) =>
      o.id === orderRowId ? { ...o, ticketStatus } : o
    );
    safeWriteJson(`${LOCAL_ORDERS_PREFIX}${sessionId}`, updated);
    recoveredStatsCache = null;
    dashboardClaimAlertsCache = null;
    return;
  }

  const { error } = await supabase
    .from("reconciled_orders")
    .update({ ticket_status: ticketStatus })
    .eq("id", orderRowId);
  if (error) {
    throw new Error(
      error.message || "Không thể cập nhật trạng thái Ticket hoàn tiền."
    );
  }

  recoveredStatsCache = null;
  dashboardClaimAlertsCache = null;
  const cached = sessionDetailCache.get(sessionId);
  if (cached) {
    sessionDetailCache.set(sessionId, {
      value: {
        session: cached.value.session,
        orders: cached.value.orders.map((o) =>
          o.id === orderRowId ? { ...o, ticketStatus } : o
        ),
      },
      fetchedAt: Date.now(),
    });
  }
}

// ============================================================================
// Billing & Subscriptions
// ============================================================================
export async function fetchBillingPricingContext(opts?: {
  forceRefresh?: boolean;
}): Promise<BillingPricingContext> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    const prof = await getCurrentProfile();
    const prorationCtx: ActiveProProrationContext | null =
      prof?.planTier === "pro" && prof.planStartedAt && prof.planExpiresAt
        ? {
            currentTier: "pro",
            paidAmountVnd: PLANS.pro.priceVnd,
            startsAt: prof.planStartedAt,
            expiresAt: prof.planExpiresAt,
          }
        : null;
    return {
      eligibleForFirstMonthPromo: !prof?.hasUsedFirstMonthPromo,
      prorationCtx,
    };
  }

  const tabStatus = await ensureActiveTabSession();
  if (tabStatus === "guest" || tabStatus === "expired") {
    seedGuestCaches();
    return { eligibleForFirstMonthPromo: true, prorationCtx: null };
  }

  if (!opts?.forceRefresh && billingCtxCache && isFresh(billingCtxCache)) {
    return billingCtxCache.value;
  }

  return dedupeRequest("fetchBillingPricingContext", async () => {
    try {
      const res = await fetch("/api/subscriptions/checkout", {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        ok: boolean;
        eligibleForFirstMonthPromo?: boolean;
        prorationCtx?: ActiveProProrationContext | null;
      };
      const resolved: BillingPricingContext = {
        eligibleForFirstMonthPromo: data.eligibleForFirstMonthPromo ?? false,
        prorationCtx: data.prorationCtx ?? null,
      };
      billingCtxCache = { value: resolved, fetchedAt: Date.now() };
      return resolved;
    } catch {
      return (
        billingCtxCache?.value ?? {
          eligibleForFirstMonthPromo: false,
          prorationCtx: null,
        }
      );
    }
  });
}

export async function fetchFirstMonthPromoEligibility(): Promise<boolean> {
  const ctx = await fetchBillingPricingContext();
  return ctx.eligibleForFirstMonthPromo;
}

export async function createPendingSubscription(
  planCode: PaidPlanCode,
  billingMonths: BillingCycleMonths = 1
): Promise<SubscriptionRecord> {
  const supabase = getSupabaseBrowserClient();

  if (!supabase) {
    const prof = await getCurrentProfile();
    const eligible = !prof?.hasUsedFirstMonthPromo;
    const quote = calculateCyclePrice(planCode, billingMonths, eligible);
    const paymentRef = generatePaymentRef(planCode);
    return {
      id: randomId(),
      userId: "local-demo-user",
      planCode,
      billingMonths,
      originalAmountVnd: quote.originalTotalVnd,
      discountPct: quote.discountPct,
      isFirstMonthPromo: quote.isFirstMonthPromo,
      status: "pending",
      amountVnd: quote.finalTotalVnd,
      paymentRef,
      startsAt: null,
      endsAt: null,
      createdAt: new Date().toISOString(),
    };
  }

  const res = await fetch("/api/subscriptions/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planCode, billingMonths }),
  });

  const payload = (await res.json()) as {
    ok: boolean;
    subscription?: SubscriptionRecord;
    error?: string;
  };

  if (!res.ok || !payload.ok || !payload.subscription) {
    throw new Error(payload.error ?? "Không thể tạo giao dịch nâng cấp.");
  }

  return payload.subscription;
}

export async function checkSubscriptionStatus(
  paymentRef: string
): Promise<"pending" | "active" | "expired" | "cancelled"> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return "pending";

  const { data } = await supabase
    .from("subscriptions")
    .select("status")
    .eq("payment_ref", paymentRef)
    .single();

  const status =
    (data?.status as "pending" | "active" | "expired" | "cancelled") ??
    "pending";
  if (status === "active") {
    invalidateBillingAndProfileCache();
  }
  return status;
}

export function simulateLocalProUpgrade(
  planCode: PaidPlanCode,
  billingMonths: BillingCycleMonths = 1
): UserProfile {
  const current = safeReadJson<UserProfile>(LOCAL_PROFILE_KEY, {
    id: "local-demo-user",
    email: "demo@soisan.vn",
    fullName: "Chủ Shop Demo (Cục bộ)",
    avatarUrl: null,
    phone: "",
    shopeeUrl: "",
    tiktokUrl: "",
    role: "superadmin",
    isBanned: false,
    planTier: "free",
    monthlyOrderLimit: PLANS.free.monthlyOrderLimit,
    agencyBrandName: "",
    planStartedAt: null,
    planExpiresAt: null,
    hasUsedFirstMonthPromo: false,
    createdAt: new Date().toISOString(),
  });

  const now = new Date();
  const window = computeSubscriptionWindow({
    now,
    currentTier: current.planTier,
    currentStartedAt: current.planStartedAt,
    currentExpiresAt: current.planExpiresAt,
    incomingTier: planCode,
    billingMonths,
  });

  const upgraded: UserProfile = {
    ...current,
    planTier: planCode,
    monthlyOrderLimit: PLANS[planCode].monthlyOrderLimit,
    planStartedAt: window.startsAt.toISOString(),
    planExpiresAt: window.endsAt.toISOString(),
    hasUsedFirstMonthPromo: true,
  };
  safeWriteJson(LOCAL_PROFILE_KEY, upgraded);
  profileCache = { value: upgraded, fetchedAt: Date.now() };
  billingCtxCache = null;
  return upgraded;
}
