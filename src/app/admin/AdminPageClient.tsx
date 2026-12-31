"use client";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import dynamic from "next/dynamic";
import {
  Shield,
  Users,
  Crown,
  Ban,
  CheckCircle2,
  Trash2,
  Search,
  RefreshCw,
  AlertOctagon,
  FileSpreadsheet,
  LifeBuoy,
  Phone,
  ExternalLink,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { PaginationBar } from "@/components/PaginationBar";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";
import {
  type AdminDashboardSnapshot,
  type AdminStats,
  type AdminUserRow,
  fetchAdminDashboardData,
  fetchAdminSupportReports,
  getCurrentProfile,
  invalidateBillingAndProfileCache,
  peekCachedAdminReports,
  peekCachedAdminSnapshot,
  peekCachedProfile,
  setAdminSnapshotCache,
} from "@/lib/db/audit-service";
import {
  dispatchSupportBadgeUpdate,
  resolveAdminBadgeCountsFromStats,
  SUPPORT_BADGE_EVENT,
  type SupportBadgeEventDetail,
} from "@/lib/support/inbox-helpers";
import { toSafeExternalHttpUrl } from "@/lib/security/url-safety";
import { formatVnd } from "@/lib/reconcile/engine";
import {
  deriveAdminAccountStatus,
  evaluatePlanExpiry,
  formatExactDateTimeVn,
  formatRemainingDurationVn,
  inferPlanCycleInfo,
} from "@/lib/payments/vietqr";
import type { BillingCycleMonths, PlanTier, UserRole } from "@/lib/db/types";

const AdminSupportReportsTab = dynamic(
  () =>
    import("@/components/AdminSupportReportsTab").then(
      (m) => m.AdminSupportReportsTab
    ),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[360px] rounded-2xl border border-slate-200 bg-white py-16 text-center text-xs font-semibold text-slate-500">
        Đang mở hộp thư báo cáo sự cố...
      </div>
    ),
  }
);

const ADMIN_PAGE_SIZE = 20;

export function AdminPageClient({
  initialSnapshot = null,
  serverNowMs,
}: {
  initialSnapshot?: AdminDashboardSnapshot | null;
  serverNowMs?: number;
} = {}) {
  const initialSnap = initialSnapshot ?? peekCachedAdminSnapshot();
  const [referenceNowMs, setReferenceNowMs] = useState<number>(
    () => serverNowMs ?? Date.now()
  );
  const [stats, setStats] = useState<AdminStats | null>(
    () => initialSnap?.stats ?? null
  );
  const [users, setUsers] = useState<AdminUserRow[]>(
    () => initialSnap?.users ?? []
  );
  const [loading, setLoading] = useState(() => !initialSnap);
  const [fetching, setFetching] = useState(() => !initialSnap);
  useDataLoadingIndicator(loading || fetching);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [adminTab, setAdminTab] = useState<"users" | "reports">("users");
  const [unreadOpenReportsCount, setUnreadOpenReportsCount] = useState<number>(
    () => initialSnap?.stats?.unreadOpenReportsCount ?? 0
  );
  const [inProgressReportsCount, setInProgressReportsCount] = useState<number>(
    () => initialSnap?.stats?.inProgressReportsCount ?? 0
  );
  const [totalReportsCount, setTotalReportsCount] = useState<number | null>(
    () =>
      initialSnap?.stats?.totalReportsCount ??
      peekCachedAdminReports()?.reports.length ??
      null
  );
  const [filter, setFilter] = useState<
    "all" | PlanTier | "unverified" | "banned"
  >("all");
  const [page, setPage] = useState(1);
  const [confirmDeleteUser, setConfirmDeleteUser] =
    useState<AdminUserRow | null>(null);

  const loadAdminData = useCallback(async (force = false) => {
    if (!peekCachedAdminSnapshot()) setLoading(true);
    setFetching(true);
    setError(null);
    try {
      const [snap, currentProfile] = await Promise.all([
        fetchAdminDashboardData({ forceRefresh: force }),
        getCurrentProfile().catch(() => peekCachedProfile()),
      ]);
      setStats(snap.stats);
      setUsers(snap.users);
      setReferenceNowMs(Date.now());
      const adminId = currentProfile?.id ?? peekCachedProfile()?.id ?? "admin";
      const counts = resolveAdminBadgeCountsFromStats(adminId, snap.stats);
      setUnreadOpenReportsCount(counts.unreadOpen);
      setInProgressReportsCount(counts.inProgress);
      if (typeof snap.stats?.totalReportsCount === "number") {
        setTotalReportsCount(snap.stats.totalReportsCount);
      }
      dispatchSupportBadgeUpdate({
        adminUnreadOpen: counts.unreadOpen,
        adminInProgress: counts.inProgress,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Lỗi tải dữ liệu quản trị."
      );
    } finally {
      setLoading(false);
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    const onBadgeUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<SupportBadgeEventDetail>).detail;
      if (typeof detail?.adminUnreadOpen === "number") {
        setUnreadOpenReportsCount(detail.adminUnreadOpen);
      }
      if (typeof detail?.adminInProgress === "number") {
        setInProgressReportsCount(detail.adminInProgress);
      }
    };
    window.addEventListener(SUPPORT_BADGE_EVENT, onBadgeUpdate);
    return () => window.removeEventListener(SUPPORT_BADGE_EVENT, onBadgeUpdate);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "reports") {
      setAdminTab("reports");
    }
    if (initialSnapshot) {
      // Prime client SWR cache from SSR snapshot so switching tabs and returning is 0ms,
      // and broadcast fresh report badge counts without triggering a duplicate network fetch!
      setAdminSnapshotCache(initialSnapshot);
      const adminId = peekCachedProfile()?.id ?? "admin";
      const counts = resolveAdminBadgeCountsFromStats(
        adminId,
        initialSnapshot.stats
      );
      setUnreadOpenReportsCount(counts.unreadOpen);
      setInProgressReportsCount(counts.inProgress);
      dispatchSupportBadgeUpdate({
        adminUnreadOpen: counts.unreadOpen,
        adminInProgress: counts.inProgress,
      });
      return;
    }
    void loadAdminData(true);
  }, [initialSnapshot, loadAdminData]);

  const flash = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(null), 3000);
  };

  const recomputeStats = (
    nextUsers: AdminUserRow[],
    base: AdminStats | null
  ): AdminStats | null => {
    if (!base) return null;
    return {
      ...base,
      totalUsers: nextUsers.length,
      proUsers: nextUsers.filter((u) => u.planTier === "pro").length,
      agencyUsers: nextUsers.filter((u) => u.planTier === "agency").length,
      bannedUsers: nextUsers.filter((u) => u.isBanned).length,
      unverifiedUsers: nextUsers.filter(
        (u) => !u.isBanned && !u.isEmailVerified
      ).length,
    };
  };

  const handlePatchUser = async (
    userId: string,
    payload: {
      planTier?: PlanTier;
      billingMonths?: BillingCycleMonths;
      testExpireMinutes?: number;
      testExpireSeconds?: number;
      resetFirstMonthPromo?: boolean;
      isBanned?: boolean;
      role?: UserRole;
    },
    successMsg: string
  ) => {
    setBusyUserId(userId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok: boolean;
        profile?: Record<string, unknown>;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Không thể cập nhật người dùng.");
      }

      const p = data.profile;
      const nextUsers = users.map((row) =>
        row.id === userId && p
          ? {
              ...row,
              planTier: (p.plan_tier as PlanTier) ?? row.planTier,
              monthlyOrderLimit: Number(
                p.monthly_order_limit ?? row.monthlyOrderLimit
              ),
              planStartedAt: (p.plan_started_at as string | null) ?? null,
              planExpiresAt: (p.plan_expires_at as string | null) ?? null,
              hasUsedFirstMonthPromo: Boolean(
                p.has_used_first_month_promo ?? row.hasUsedFirstMonthPromo
              ),
              isBanned: Boolean(p.is_banned ?? row.isBanned),
              role: (p.role as UserRole) ?? row.role,
            }
          : row
      );
      const nextStats = recomputeStats(nextUsers, stats);
      setReferenceNowMs(Date.now());
      setUsers(nextUsers);
      setStats(nextStats);
      invalidateBillingAndProfileCache();
      setAdminSnapshotCache({ stats: nextStats, users: nextUsers });
      flash(successMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi cập nhật.");
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (user: AdminUserRow) => {
    setBusyUserId(user.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Không thể xóa tài khoản.");
      }
      setConfirmDeleteUser(null);
      const nextUsers = users.filter((u) => u.id !== user.id);
      const nextStats = recomputeStats(nextUsers, stats);
      setUsers(nextUsers);
      setStats(nextStats);
      invalidateBillingAndProfileCache();
      setAdminSnapshotCache({ stats: nextStats, users: nextUsers });
      flash(`Đã xóa vĩnh viễn tài khoản ${user.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi xóa tài khoản.");
    } finally {
      setBusyUserId(null);
    }
  };

  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    setPage(1);
  }, [deferredQuery, filter]);

  // Live 1-second countdown tick on /admin whenever any user has an active sub-2-minute QA expiry
  // (e.g. 10s / 1m QA presets), plus automatic DB sync refresh once a non-superadmin row hits 0s!
  useEffect(() => {
    const now = Date.now();
    let hasActiveShortCountdown = false;
    let nearestNonAdminExpiryDeltaMs: number | null = null;

    for (const u of users) {
      if (u.planTier === "free" || !u.planExpiresAt) continue;
      const expMs = new Date(u.planExpiresAt).getTime();
      if (Number.isNaN(expMs)) continue;
      const delta = expMs - now;
      if (delta > 0 && delta <= 120_000) {
        hasActiveShortCountdown = true;
        if (
          u.role !== "superadmin" &&
          (nearestNonAdminExpiryDeltaMs === null ||
            delta < nearestNonAdminExpiryDeltaMs)
        ) {
          nearestNonAdminExpiryDeltaMs = delta;
        }
      }
    }

    const tick = window.setInterval(
      () => {
        setReferenceNowMs(Date.now());
      },
      hasActiveShortCountdown ? 1_000 : 30_000
    );

    let expiryRefreshTimer: number | null = null;
    if (nearestNonAdminExpiryDeltaMs !== null) {
      expiryRefreshTimer = window.setTimeout(() => {
        setReferenceNowMs(Date.now());
        void loadAdminData(true);
      }, nearestNonAdminExpiryDeltaMs + 450);
    }

    return () => {
      window.clearInterval(tick);
      if (expiryRefreshTimer !== null) {
        window.clearTimeout(expiryRefreshTimer);
      }
    };
  }, [users, loadAdminData]);

  const userCounts = useMemo(() => {
    let free = 0;
    let pro = 0;
    let agency = 0;
    let unverified = 0;
    let banned = 0;
    for (const u of users) {
      if (u.planTier === "free") free++;
      else if (u.planTier === "pro") pro++;
      else if (u.planTier === "agency") agency++;
      if (u.isBanned) banned++;
      else if (!u.isEmailVerified) unverified++;
    }
    return { all: users.length, free, pro, agency, unverified, banned };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === "banned" && !u.isBanned) return false;
      if (filter === "unverified" && (u.isBanned || u.isEmailVerified)) {
        return false;
      }
      if (
        filter !== "all" &&
        filter !== "banned" &&
        filter !== "unverified" &&
        u.planTier !== filter
      ) {
        return false;
      }
      if (
        q &&
        !u.email.toLowerCase().includes(q) &&
        !u.fullName.toLowerCase().includes(q) &&
        !(u.phone ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [users, deferredQuery, filter]);

  const pagedUsers = useMemo(() => {
    const start = (page - 1) * ADMIN_PAGE_SIZE;
    return filteredUsers.slice(start, start + ADMIN_PAGE_SIZE);
  }, [filteredUsers, page]);

  return (
    <div
      data-soisan-route="/admin"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />
      <main className="mx-auto min-h-[720px] max-w-7xl space-y-6 px-4 pt-7 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-600 text-white shadow-xs">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">
                Bảng Quản Trị Superadmin
              </h1>
              <p className="text-xs text-slate-500">
                Quản lý người dùng, kích hoạt gói Pro / Agency thủ công, khóa (Ban) hoặc xóa tài khoản.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAdminData(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Làm mới dữ liệu
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        {actionNotice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {actionNotice}
          </div>
        )}

        {/* System Stats */}
        {stats ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TỔNG NGƯỜI DÙNG</span>
                <Users className="h-4 w-4 text-slate-400" />
              </div>
              <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                {stats.totalUsers}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                <span className="font-semibold text-amber-700">
                  {stats.unverifiedUsers} chưa xác minh
                </span>{" "}
                • {stats.bannedUsers} đã khóa
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold text-amber-800">
                <span>KHÁCH TRẢ PHÍ</span>
                <Crown className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-extrabold text-amber-900 tabular-nums">
                {stats.proUsers + stats.agencyUsers}
              </div>
              <div className="mt-1 text-xs text-amber-800">
                {stats.proUsers} Pro • {stats.agencyUsers} Agency • Đã thu VietQR:{" "}
                <strong>{formatVnd(stats.totalRevenueVnd ?? 0)}</strong>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>PHIÊN ĐỐI SOÁT TOÀN HỆ THỐNG</span>
                <FileSpreadsheet className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                {stats.totalSessions}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Tổng GMV: {formatVnd(stats.totalGmv)}
              </div>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold text-rose-700">
                <span>THẤT THOÁT ĐÃ SOI RA</span>
                <AlertOctagon className="h-4 w-4 text-rose-600" />
              </div>
              <div className="mt-2 text-2xl font-extrabold text-rose-700 tabular-nums">
                {formatVnd(stats.totalLeakCaught)}
              </div>
              <div className="mt-1 text-xs text-rose-600">
                Tổng giá trị giúp khách phát hiện
              </div>
            </div>
          </div>
        ) : loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[108px] rounded-2xl border border-slate-200 bg-white p-5"
              />
            ))}
          </div>
        ) : null}

        {/* Admin Section Tabs: Users vs Issue Reports */}
        {!error && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setAdminTab("users")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                adminTab === "users"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Users className="h-4 w-4" />
              Quản lý tài khoản ({users.length})
            </button>
            <button
              type="button"
              onMouseEnter={() => {
                if (!peekCachedAdminReports()) {
                  void fetchAdminSupportReports().catch(() => undefined);
                }
              }}
              onClick={() => setAdminTab("reports")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                adminTab === "reports"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <LifeBuoy className="h-4 w-4 text-rose-500" />
              Báo cáo sự cố khách hàng
              {totalReportsCount !== null ? ` (${totalReportsCount})` : ""}
              {unreadOpenReportsCount > 0 ? (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                  {unreadOpenReportsCount} mới
                </span>
              ) : inProgressReportsCount > 0 ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                  {inProgressReportsCount} đang xử lý
                </span>
              ) : null}
            </button>
          </div>
        )}

        {/* Support Reports Inbox Tab (lazy-loaded on demand!) */}
        {!error && (
          <div key={adminTab} className="soisan-tab-enter">
            {adminTab === "reports" && (
              <AdminSupportReportsTab
                onCountsChange={(counts) => {
                  setUnreadOpenReportsCount(counts.unreadOpen);
                  setInProgressReportsCount(counts.inProgress);
                  setTotalReportsCount(counts.total);
                }}
              />
            )}

            {/* User Table */}
            {adminTab === "users" && (
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all" as const, label: `Tất cả (${userCounts.all})` },
                  { id: "free" as const, label: `Free (${userCounts.free})` },
                  { id: "pro" as const, label: `Pro (${userCounts.pro})` },
                  {
                    id: "agency" as const,
                    label: `Agency (${userCounts.agency})`,
                  },
                  {
                    id: "unverified" as const,
                    label: `Chưa xác minh (${userCounts.unverified})`,
                  },
                  {
                    id: "banned" as const,
                    label: `Đã khóa (${userCounts.banned})`,
                  },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setFilter(pill.id)}
                    className={`min-h-[36px] rounded-full border px-3 py-1.5 text-[11px] font-semibold transition md:min-h-0 md:py-1 ${
                      filter === pill.id
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  aria-label="Tìm email, tên hoặc số điện thoại người dùng"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm email, tên hoặc SĐT..."
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:w-64 md:min-h-0 md:py-1.5"
                />
              </div>
            </div>

            {loading ? (
              <div className="min-h-[420px] space-y-3 p-6 animate-pulse">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-slate-200/70" />
                ))}
              </div>
            ) : (
              (() => {
                const handlePlanSelectChange = (
                  u: AdminUserRow,
                  raw: string
                ) => {
                  if (!raw) return;
                  if (raw === "free") {
                    void handlePatchUser(
                      u.id,
                      { planTier: "free" },
                      `Đã chuyển ${u.email} về gói FREE.`
                    );
                  } else if (raw === "pro:exp10s") {
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: "pro",
                        testExpireSeconds: 10,
                      },
                      `Đã đặt ${u.email} đếm ngược hết hạn PRO sau 10 giây (tự hạ về Free & khóa shop vượt hạn mức khi hết giờ).`
                    );
                  } else if (raw === "pro:warn12h") {
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: "pro",
                        testExpireMinutes: 720,
                      },
                      `Đã đặt ${u.email} còn 12 giờ hạn PRO (để test Popup cảnh báo 24h & thưởng +3 ngày).`
                    );
                  } else if (raw === "pro:exp1m") {
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: "pro",
                        testExpireMinutes: 1,
                      },
                      `Đã đặt ${u.email} hết hạn PRO sau 1 phút (để test tự hạ về Free).`
                    );
                  } else if (raw === "agency:exp10s") {
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: "agency",
                        testExpireSeconds: 10,
                      },
                      `Đã đặt ${u.email} đếm ngược hết hạn AGENCY sau 10 giây (tự hạ về Free & khóa shop vượt hạn mức khi hết giờ).`
                    );
                  } else if (raw === "agency:warn12h") {
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: "agency",
                        testExpireMinutes: 720,
                      },
                      `Đã đặt ${u.email} còn 12 giờ hạn AGENCY (để test Popup cảnh báo 24h & thưởng +3 ngày).`
                    );
                  } else if (raw === "agency:exp1m") {
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: "agency",
                        testExpireMinutes: 1,
                      },
                      `Đã đặt ${u.email} hết hạn AGENCY sau 1 phút (để test tự hạ về Free).`
                    );
                  } else {
                    const [nextPlan, monthsStr] = raw.split(":");
                    const months = Number(monthsStr) as BillingCycleMonths;
                    if (
                      (nextPlan !== "pro" && nextPlan !== "agency") ||
                      ![1, 3, 6, 12].includes(months)
                    ) {
                      return;
                    }
                    void handlePatchUser(
                      u.id,
                      {
                        planTier: nextPlan,
                        billingMonths: months,
                      },
                      `Đã cấp gói ${nextPlan.toUpperCase()} (${months} tháng) cho ${u.email}.`
                    );
                  }
                };

                const renderPlanOptions = () => (
                  <>
                    <option value="">⚡ Đổi gói / Gia hạn...</option>
                    <optgroup label="Cấp gói PRO (5 shop + Excel 4 Sheet)">
                      <option value="pro:1">+ Cấp PRO — 1 tháng</option>
                      <option value="pro:3">+ Cấp PRO — 3 tháng</option>
                      <option value="pro:6">+ Cấp PRO — 6 tháng</option>
                      <option value="pro:12">+ Cấp PRO — 12 tháng</option>
                    </optgroup>
                    <optgroup label="Cấp gói AGENCY (15 shop + Gộp + White-label)">
                      <option value="agency:1">+ Cấp AGENCY — 1 tháng</option>
                      <option value="agency:3">+ Cấp AGENCY — 3 tháng</option>
                      <option value="agency:6">+ Cấp AGENCY — 6 tháng</option>
                      <option value="agency:12">+ Cấp AGENCY — 12 tháng</option>
                    </optgroup>
                    <optgroup label="Hạ gói & Công cụ QA Test">
                      <option value="free">Hạ về FREE (0₫ — 1 shop)</option>
                      <option value="pro:exp10s">
                        [QA] Đặt PRO còn 10s (Đếm ngược hết hạn)
                      </option>
                      <option value="agency:exp10s">
                        [QA] Đặt AGENCY còn 10s (Đếm ngược hết hạn)
                      </option>
                      <option value="pro:exp1m">
                        [QA] Đặt PRO còn 1 phút (Test hết hạn)
                      </option>
                      <option value="agency:exp1m">
                        [QA] Đặt AGENCY còn 1 phút (Test hết hạn)
                      </option>
                      <option value="pro:warn12h">
                        [QA] Đặt PRO còn 12h (Test Popup 24h)
                      </option>
                      <option value="agency:warn12h">
                        [QA] Đặt AGENCY còn 12h (Test Popup 24h)
                      </option>
                    </optgroup>
                  </>
                );

                return (
                  <>
                    {/* Mobile Card List (< 768px) for ergonomic touch actions */}
                    <div className="divide-y divide-slate-200 md:hidden">
                      {pagedUsers.map((u) => {
                        const isBusy = busyUserId === u.id;
                        const safeShopee = toSafeExternalHttpUrl(u.shopeeUrl);
                        const safeTiktok = toSafeExternalHttpUrl(u.tiktokUrl);
                        const statusMeta = deriveAdminAccountStatus({
                          isBanned: u.isBanned,
                          isEmailVerified: u.isEmailVerified,
                        });
                        const cycleInfo = inferPlanCycleInfo(
                          u.planStartedAt,
                          u.planExpiresAt
                        );
                        const evalPlan = evaluatePlanExpiry({
                          planTier: u.planTier,
                          role: u.role,
                          planExpiresAt: u.planExpiresAt,
                          now: new Date(referenceNowMs),
                        });
                        const superadminExpiryMs =
                          u.role === "superadmin" &&
                          u.planTier !== "free" &&
                          u.planExpiresAt
                            ? new Date(u.planExpiresAt).getTime() - referenceNowMs
                            : null;
                        const displayMsRemaining =
                          evalPlan.msRemaining !== null
                            ? evalPlan.msRemaining
                            : superadminExpiryMs !== null &&
                                !Number.isNaN(superadminExpiryMs)
                              ? superadminExpiryMs
                              : null;
                        const displayIsExpired =
                          evalPlan.isExpired ||
                          (displayMsRemaining !== null &&
                            displayMsRemaining <= 0);
                        const tierBadgeCls =
                          u.planTier === "agency"
                            ? "bg-purple-100 text-purple-800 border-purple-200"
                            : u.planTier === "pro"
                              ? "bg-amber-100 text-amber-900 border-amber-200"
                              : "bg-slate-100 text-slate-700 border-slate-200";

                        return (
                          <div
                            key={u.id}
                            className={`space-y-3 p-4 text-xs ${
                              u.isBanned ? "bg-rose-50/40" : "bg-white"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate font-bold text-slate-900">
                                  {u.fullName}{" "}
                                  {u.isSelf && (
                                    <span className="ml-1 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-700">
                                      Bạn
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[11px] text-slate-500">
                                  {u.email}
                                </div>
                              </div>
                              <div className="shrink-0 text-right tabular-nums text-[11px] text-slate-600">
                                <div>
                                  <strong>{u.shopCount}</strong> shop
                                </div>
                                <div className="text-slate-400">
                                  {u.sessionCount} kỳ
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                  u.role === "superadmin"
                                    ? "bg-purple-100 text-purple-800"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {u.role}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${statusMeta.badgeClass}`}
                              >
                                {statusMeta.label}
                              </span>
                              {u.authProviders?.includes("google") && (
                                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                                  Google
                                </span>
                              )}
                              {u.phone && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                  <Phone className="h-2.5 w-2.5" />
                                  {u.phone}
                                </span>
                              )}
                              {safeShopee && (
                                <a
                                  href={safeShopee}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700"
                                >
                                  Shopee
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                              {safeTiktok && (
                                <a
                                  href={safeTiktok}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="soisan-tiktok-badge inline-flex items-center gap-0.5 rounded-md border px-2 py-0.5 text-[11px] font-bold"
                                >
                                  TikTok
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>

                            <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-extrabold uppercase ${tierBadgeCls}`}
                                >
                                  {u.planTier}
                                  {u.planTier !== "free" &&
                                    ` • ${cycleInfo.label}`}
                                </span>
                                {displayMsRemaining !== null && (
                                  <span
                                    className={`tabular-nums text-[11px] font-bold ${
                                      displayIsExpired
                                        ? u.role === "superadmin"
                                          ? "text-purple-700"
                                          : "text-rose-600"
                                        : evalPlan.shouldShow24hWarning
                                          ? "text-amber-700"
                                          : "text-emerald-700"
                                    }`}
                                  >
                                    {displayIsExpired
                                      ? u.role === "superadmin"
                                        ? "Hết hạn gói (Miễn hạ)"
                                        : "Đã hết hạn"
                                      : `Còn ${formatRemainingDurationVn(displayMsRemaining)}`}
                                  </span>
                                )}
                              </div>

                              <select
                                disabled={isBusy}
                                value=""
                                aria-label={`Đổi gói thủ công cho ${u.email}`}
                                onChange={(e) =>
                                  handlePlanSelectChange(u, e.target.value)
                                }
                                className="min-h-[40px] w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-slate-900 focus:outline-none disabled:opacity-50"
                              >
                                {renderPlanOptions()}
                              </select>

                              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                                <span>
                                  {u.planTier !== "free" && u.planExpiresAt
                                    ? `Hết hạn: ${formatExactDateTimeVn(u.planExpiresAt)}`
                                    : u.planTier === "free"
                                      ? "Không thời hạn (Free)"
                                      : "Không thời hạn"}
                                </span>
                                <span>
                                  Tham gia{" "}
                                  {new Date(u.createdAt).toLocaleDateString(
                                    "vi-VN",
                                    { timeZone: "Asia/Ho_Chi_Minh" }
                                  )}
                                </span>
                              </div>
                            </div>

                            {u.isSelf ? (
                              <div className="text-[11px] font-medium text-slate-400">
                                Tài khoản hiện tại (bảo vệ chống tự khóa/xóa)
                              </div>
                            ) : (
                              <div className="grid grid-cols-3 gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handlePatchUser(
                                      u.id,
                                      {
                                        role:
                                          u.role === "superadmin"
                                            ? "user"
                                            : "superadmin",
                                      },
                                      u.role === "superadmin"
                                        ? `Đã hạ quyền ${u.email} về User thường.`
                                        : `Đã cấp quyền Superadmin cho ${u.email}.`
                                    )
                                  }
                                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2 py-2 text-[11px] font-bold text-purple-800 hover:bg-purple-100 disabled:opacity-50"
                                >
                                  <Shield className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    {u.role === "superadmin"
                                      ? "Gỡ Admin"
                                      : "Cấp Admin"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handlePatchUser(
                                      u.id,
                                      { isBanned: !u.isBanned },
                                      u.isBanned
                                        ? `Đã mở khóa tài khoản ${u.email}.`
                                        : `Đã khóa (Ban) tài khoản ${u.email}.`
                                    )
                                  }
                                  className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-bold transition disabled:opacity-50 ${
                                    u.isBanned
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                      : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                  }`}
                                >
                                  <Ban className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    {u.isBanned ? "Mở khóa" : "Khóa"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteUser(u)}
                                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                  <span>Xóa</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table (>= 768px) */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-3">Tài khoản &amp; Liên hệ</th>
                            <th className="px-4 py-3">Quyền / Trạng thái</th>
                            <th className="px-4 py-3 text-right">Shop / Phiên</th>
                            <th className="px-4 py-3">Đổi gói thủ công</th>
                            <th className="px-4 py-3 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pagedUsers.map((u) => {
                            const isBusy = busyUserId === u.id;
                            const safeShopee = toSafeExternalHttpUrl(u.shopeeUrl);
                            const safeTiktok = toSafeExternalHttpUrl(u.tiktokUrl);
                            return (
                              <tr
                                key={u.id}
                                className={
                                  u.isBanned
                                    ? "bg-rose-50/40 hover:bg-rose-50/70"
                                    : "hover:bg-slate-50"
                                }
                              >
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-900">
                                    {u.fullName}{" "}
                                    {u.isSelf && (
                                      <span className="ml-1 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-700">
                                        Bạn
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {u.email}
                                  </div>
                                  {(u.phone || safeShopee || safeTiktok) && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                      {u.phone && (
                                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                          <Phone className="h-2.5 w-2.5" />
                                          {u.phone}
                                        </span>
                                      )}
                                      {safeShopee && (
                                        <a
                                          href={safeShopee}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-0.5 rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 hover:bg-orange-100"
                                        >
                                          Shopee
                                          <ExternalLink className="h-2.5 w-2.5" />
                                        </a>
                                      )}
                                      {safeTiktok && (
                                        <a
                                          href={safeTiktok}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="soisan-tiktok-badge inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-bold"
                                        >
                                          TikTok Shop
                                          <ExternalLink className="h-2.5 w-2.5" />
                                        </a>
                                      )}
                                    </div>
                                  )}
                                  <div className="mt-1 text-[10px] text-slate-400">
                                    Tham gia{" "}
                                    {new Date(u.createdAt).toLocaleDateString(
                                      "vi-VN",
                                      { timeZone: "Asia/Ho_Chi_Minh" }
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  {(() => {
                                    const statusMeta = deriveAdminAccountStatus({
                                      isBanned: u.isBanned,
                                      isEmailVerified: u.isEmailVerified,
                                    });
                                    return (
                                      <div className="flex flex-wrap gap-1.5">
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                            u.role === "superadmin"
                                              ? "bg-purple-100 text-purple-800"
                                              : "bg-slate-100 text-slate-600"
                                          }`}
                                        >
                                          {u.role}
                                        </span>
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${statusMeta.badgeClass}`}
                                        >
                                          {statusMeta.label}
                                        </span>
                                        {u.authProviders?.includes("google") && (
                                          <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                                            Google
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                                  <div>
                                    <strong>{u.shopCount}</strong> shop
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {u.sessionCount} kỳ đối soát
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  {(() => {
                                    const cycleInfo = inferPlanCycleInfo(
                                      u.planStartedAt,
                                      u.planExpiresAt
                                    );
                                    const evalPlan = evaluatePlanExpiry({
                                      planTier: u.planTier,
                                      role: u.role,
                                      planExpiresAt: u.planExpiresAt,
                                      now: new Date(referenceNowMs),
                                    });
                                    const superadminExpiryMs =
                                      u.role === "superadmin" &&
                                      u.planTier !== "free" &&
                                      u.planExpiresAt
                                        ? new Date(u.planExpiresAt).getTime() -
                                          referenceNowMs
                                        : null;
                                    const displayMsRemaining =
                                      evalPlan.msRemaining !== null
                                        ? evalPlan.msRemaining
                                        : superadminExpiryMs !== null &&
                                            !Number.isNaN(superadminExpiryMs)
                                          ? superadminExpiryMs
                                          : null;
                                    const displayIsExpired =
                                      evalPlan.isExpired ||
                                      (displayMsRemaining !== null &&
                                        displayMsRemaining <= 0);
                                    const tierBadgeCls =
                                      u.planTier === "agency"
                                        ? "bg-purple-100 text-purple-800 border-purple-200"
                                        : u.planTier === "pro"
                                          ? "bg-amber-100 text-amber-900 border-amber-200"
                                          : "bg-slate-100 text-slate-700 border-slate-200";
                                    return (
                                      <div className="space-y-1.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span
                                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-extrabold uppercase ${tierBadgeCls}`}
                                          >
                                            {u.planTier}
                                            {u.planTier !== "free" &&
                                              ` • ${cycleInfo.label}`}
                                          </span>
                                          {displayMsRemaining !== null && (
                                            <span
                                              title={
                                                u.role === "superadmin"
                                                  ? "Tài khoản Superadmin vẫn giữ toàn quyền kể cả khi gói hết hạn"
                                                  : undefined
                                              }
                                              className={`tabular-nums text-[10px] font-bold ${
                                                displayIsExpired
                                                  ? u.role === "superadmin"
                                                    ? "text-purple-700"
                                                    : "text-rose-600"
                                                  : evalPlan.shouldShow24hWarning
                                                    ? "text-amber-700"
                                                    : "text-emerald-700"
                                              }`}
                                            >
                                              {displayIsExpired
                                                ? u.role === "superadmin"
                                                  ? "Hết hạn gói (Miễn hạ)"
                                                  : "Đã hết hạn"
                                                : `Còn ${formatRemainingDurationVn(displayMsRemaining)}`}
                                            </span>
                                          )}
                                        </div>

                                        <select
                                          disabled={isBusy}
                                          value=""
                                          aria-label={`Đổi gói thủ công cho ${u.email}`}
                                          onChange={(e) =>
                                            handlePlanSelectChange(u, e.target.value)
                                          }
                                          className="w-full max-w-[235px] cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-slate-900 focus:outline-none disabled:opacity-50"
                                        >
                                          {renderPlanOptions()}
                                        </select>

                                        <div className="text-[10px] text-slate-500">
                                          {u.planTier !== "free" && u.planExpiresAt
                                            ? `Hết hạn: ${formatExactDateTimeVn(u.planExpiresAt)}`
                                            : u.planTier === "free"
                                              ? "Không thời hạn (Free)"
                                              : "Không thời hạn"}
                                          {u.hasUsedFirstMonthPromo && (
                                            <span className="ml-1.5 font-semibold text-rose-600">
                                              • Đã dùng Sale đầu
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {u.isSelf ? (
                                    <span className="text-[11px] text-slate-400">
                                      Tài khoản hiện tại
                                    </span>
                                  ) : (
                                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handlePatchUser(
                                            u.id,
                                            {
                                              role:
                                                u.role === "superadmin"
                                                  ? "user"
                                                  : "superadmin",
                                            },
                                            u.role === "superadmin"
                                              ? `Đã hạ quyền ${u.email} về User thường.`
                                              : `Đã cấp quyền Superadmin cho ${u.email}.`
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1.5 text-[11px] font-bold text-purple-800 hover:bg-purple-100 disabled:opacity-50"
                                      >
                                        <Shield className="h-3.5 w-3.5" />
                                        {u.role === "superadmin"
                                          ? "Gỡ Admin"
                                          : "Cấp Admin"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handlePatchUser(
                                            u.id,
                                            { isBanned: !u.isBanned },
                                            u.isBanned
                                              ? `Đã mở khóa tài khoản ${u.email}.`
                                              : `Đã khóa (Ban) tài khoản ${u.email}.`
                                          )
                                        }
                                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
                                          u.isBanned
                                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                            : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                        }`}
                                      >
                                        <Ban className="h-3.5 w-3.5" />
                                        {u.isBanned ? "Mở khóa" : "Khóa (Ban)"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setConfirmDeleteUser(u)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Xóa
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <PaginationBar
                      currentPage={page}
                      totalItems={filteredUsers.length}
                      pageSize={ADMIN_PAGE_SIZE}
                      itemUnit="tài khoản"
                      onPageChange={setPage}
                    />
                  </>
                );
              })()
            )}
              </section>
            )}
          </div>
        )}
      </main>

      {/* Delete Confirmation Modal */}
      {confirmDeleteUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-base font-extrabold text-slate-900">
              Xác nhận xóa vĩnh viễn tài khoản?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Bạn chuẩn bị xóa hoàn toàn tài khoản{" "}
              <strong className="text-slate-900">{confirmDeleteUser.email}</strong>{" "}
              cùng toàn bộ gian hàng, giá vốn SKU và lịch sử đối soát của họ. Hành động này{" "}
              <strong className="text-rose-600">không thể hoàn tác</strong>.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyUserId === confirmDeleteUser.id}
                onClick={() => void handleDeleteUser(confirmDeleteUser)}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyUserId === confirmDeleteUser.id
                  ? "Đang xóa..."
                  : "Xóa vĩnh viễn"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
