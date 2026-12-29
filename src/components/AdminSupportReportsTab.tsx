"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  RefreshCw,
  Clock,
  Phone,
  Mail,
  ExternalLink,
  Send,
  CheckCircle2,
  AlertCircle,
  LifeBuoy,
  Loader2,
  Trash2,
  Sparkles,
} from "lucide-react";
import type { PlanTier, SupportReportRecord } from "@/lib/db/types";
import {
  deleteAdminSupportReport,
  fetchAdminSupportReports,
  markAdminSupportReportsSeenInDb,
  peekCachedAdminReports,
  peekCachedAdminSnapshot,
  peekCachedProfile,
  setAdminReportsCache,
  setAdminSnapshotCache,
} from "@/lib/db/audit-service";
import {
  SUPPORT_CATEGORY_META,
  SUPPORT_STATUS_META,
  type SupportReportStatus,
} from "@/lib/profile/validation";
import { toSafeExternalHttpUrl } from "@/lib/security/url-safety";
import {
  ADMIN_QUICK_REPLIES,
  computeAdminInboxCounts,
  getSeenAdminReportIds,
  markAdminReportsSeen,
  sortAdminReports,
  dispatchSupportBadgeUpdate,
} from "@/lib/support/inbox-helpers";
import { formatExactDateTimeVn } from "@/lib/payments/vietqr";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";

interface AdminSupportReportsTabProps {
  onCountsChange?: (counts: {
    unreadOpen: number;
    totalOpen: number;
    inProgress: number;
    total: number;
  }) => void;
}

function buildDraftMaps(list: SupportReportRecord[]) {
  const replies: Record<string, string> = {};
  const statuses: Record<string, SupportReportStatus> = {};
  for (const r of list) {
    replies[r.id] = r.adminReply ?? "";
    statuses[r.id] = r.status;
  }
  return { replies, statuses };
}

export function AdminSupportReportsTab({
  onCountsChange,
}: AdminSupportReportsTabProps) {
  const cachedSnap = peekCachedAdminReports();
  const initialList = cachedSnap?.reports ?? [];
  const initialDrafts = buildDraftMaps(initialList);

  const adminUserId = peekCachedProfile()?.id ?? "admin";
  // Snapshot which IDs were unseen BEFORE opening inbox so priority sort highlights fresh items cleanly
  const initialSeenRef = useRef<Set<string> | null>(null);
  if (!initialSeenRef.current) {
    initialSeenRef.current = getSeenAdminReportIds(adminUserId);
  }

  const [reports, setReports] = useState<SupportReportRecord[]>(
    () => initialList
  );
  const [loading, setLoading] = useState(() => !cachedSnap);
  const [refreshing, setRefreshing] = useState(false);
  useDataLoadingIndicator(loading || refreshing);
  const [migrationPending, setMigrationPending] = useState(
    () => cachedSnap?.migrationPending ?? false
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | SupportReportStatus>(
    "all"
  );
  const [planFilter, setPlanFilter] = useState<"all" | PlanTier>("all");
  const [query, setQuery] = useState("");
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>(
    () => initialDrafts.replies
  );
  const [draftStatuses, setDraftStatuses] = useState<
    Record<string, SupportReportStatus>
  >(() => initialDrafts.statuses);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const syncInboxSeenAndCounts = useCallback(
    (list: SupportReportRecord[], markVisibleOpenAsSeen: boolean) => {
      const openIds = list.filter((r) => r.status === "open").map((r) => r.id);
      const unreadOpenIdsInDb = list
        .filter((r) => r.status === "open" && !r.adminSeenAt)
        .map((r) => r.id);

      if (markVisibleOpenAsSeen && openIds.length > 0) {
        markAdminReportsSeen(adminUserId, openIds);
        if (unreadOpenIdsInDb.length > 0) {
          void markAdminSupportReportsSeenInDb(unreadOpenIdsInDb);
        }
      }

      const seenNow = getSeenAdminReportIds(adminUserId);
      const counts = computeAdminInboxCounts(list, seenNow);

      const adminSnap = peekCachedAdminSnapshot();
      if (adminSnap?.stats) {
        setAdminSnapshotCache({
          ...adminSnap,
          stats: {
            ...adminSnap.stats,
            totalReportsCount: list.length,
            openReportsCount: counts.totalOpen,
            unreadOpenReportsCount: counts.unreadOpen,
            inProgressReportsCount: counts.inProgress,
            openReportIds: openIds,
            unreadOpenReportIds: markVisibleOpenAsSeen ? [] : unreadOpenIdsInDb,
          },
        });
      }

      dispatchSupportBadgeUpdate({
        adminUnreadOpen: counts.unreadOpen,
        adminInProgress: counts.inProgress,
      });
      onCountsChange?.({ ...counts, total: list.length });
    },
    [adminUserId, onCountsChange]
  );

  const loadReports = useCallback(
    async (force = false) => {
      if (!peekCachedAdminReports()) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const snap = await fetchAdminSupportReports({ forceRefresh: force });
        setReports(snap.reports);
        setMigrationPending(snap.migrationPending);
        const drafts = buildDraftMaps(snap.reports);
        setDraftReplies(drafts.replies);
        setDraftStatuses(drafts.statuses);
        syncInboxSeenAndCounts(snap.reports, true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Lỗi tải báo cáo sự cố.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [syncInboxSeenAndCounts]
  );

  useEffect(() => {
    void loadReports(true);
  }, [loadReports]);

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = reports.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      const liveTier = r.currentPlanTier ?? r.planTier;
      if (planFilter !== "all" && liveTier !== planFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.userEmail.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q) ||
        r.userPhone.toLowerCase().includes(q)
      );
    });
    return sortAdminReports(matched, initialSeenRef.current ?? new Set());
  }, [reports, statusFilter, planFilter, query]);

  /**
   * Optimistic in-place save: updates UI & SWR cache in 0ms and persists via a single PATCH.
   */
  const handleSaveReport = async (
    reportId: string,
    overrideStatus?: SupportReportStatus
  ) => {
    const prevReports = reports;
    const nextStatus =
      overrideStatus ?? draftStatuses[reportId] ?? "in_progress";
    const nextReplyTrimmed = (draftReplies[reportId] ?? "").trim();
    const nowIso = new Date().toISOString();

    if (overrideStatus) {
      setDraftStatuses((prev) => ({ ...prev, [reportId]: overrideStatus }));
    }

    const optimisticList = prevReports.map((item) =>
      item.id === reportId
        ? {
            ...item,
            status: nextStatus,
            adminReply: nextReplyTrimmed || null,
            repliedAt: nextReplyTrimmed ? nowIso : null,
            updatedAt: nowIso,
          }
        : item
    );

    setReports(optimisticList);
    setAdminReportsCache({ reports: optimisticList, migrationPending });
    syncInboxSeenAndCounts(optimisticList, true);
    setSavingId(reportId);
    setError(null);

    try {
      const res = await fetch(`/api/admin/reports/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          adminReply: nextReplyTrimmed,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        report?: {
          status?: SupportReportStatus;
          admin_reply?: string | null;
          replied_at?: string | null;
          updated_at?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Không thể cập nhật báo cáo.");
      }

      if (data.report) {
        const syncedList = optimisticList.map((item) =>
          item.id === reportId
            ? {
                ...item,
                status: data.report?.status ?? item.status,
                adminReply:
                  data.report?.admin_reply !== undefined
                    ? data.report.admin_reply
                    : item.adminReply,
                repliedAt:
                  data.report?.replied_at !== undefined
                    ? data.report.replied_at
                    : item.repliedAt,
                updatedAt: data.report?.updated_at ?? item.updatedAt,
              }
            : item
        );
        setReports(syncedList);
        setAdminReportsCache({ reports: syncedList, migrationPending });
        syncInboxSeenAndCounts(syncedList, true);
      }

      setNotice(
        overrideStatus === "resolved"
          ? "Đã gửi phản hồi & đánh dấu Đã giải quyết!"
          : "Đã lưu phản hồi & cập nhật trạng thái báo cáo!"
      );
      window.setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setReports(prevReports);
      setAdminReportsCache({ reports: prevReports, migrationPending });
      syncInboxSeenAndCounts(prevReports, false);
      setError(err instanceof Error ? err.message : "Lỗi cập nhật báo cáo.");
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    const prevReports = reports;
    const optimisticList = prevReports.filter((r) => r.id !== reportId);

    setDeletingId(reportId);
    setConfirmDeleteId(null);
    setError(null);
    setReports(optimisticList);
    setAdminReportsCache({ reports: optimisticList, migrationPending });
    syncInboxSeenAndCounts(optimisticList, true);

    try {
      await deleteAdminSupportReport(reportId);
      setNotice("Đã xóa báo cáo khỏi hộp thư.");
      window.setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setReports(prevReports);
      setAdminReportsCache({ reports: prevReports, migrationPending });
      syncInboxSeenAndCounts(prevReports, false);
      setError(err instanceof Error ? err.message : "Không thể xóa báo cáo.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Filter & Search Bar */}
      <div className="space-y-3 border-b border-slate-200 px-5 py-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all" as const, label: `Tất cả (${reports.length})` },
                {
                  id: "open" as const,
                  label: `Mới tiếp nhận (${reports.filter((r) => r.status === "open").length})`,
                },
                {
                  id: "in_progress" as const,
                  label: `Đang xử lý (${reports.filter((r) => r.status === "in_progress").length})`,
                },
                {
                  id: "resolved" as const,
                  label: `Đã giải quyết (${reports.filter((r) => r.status === "resolved").length})`,
                },
                {
                  id: "closed" as const,
                  label: `Đã đóng (${reports.filter((r) => r.status === "closed").length})`,
                },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`min-h-[36px] rounded-full border px-3 py-1.5 text-[11px] font-semibold transition md:min-h-0 md:py-1 ${
                  statusFilter === pill.id
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                aria-label="Tìm báo cáo sự cố theo tiêu đề, email hoặc số điện thoại"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tiêu đề, email, SĐT..."
                className="min-h-[40px] w-full rounded-xl border border-slate-200 py-2 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none md:min-h-0 md:py-1.5"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadReports(true)}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 md:min-h-0 md:px-3 md:py-1.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || refreshing ? "animate-spin" : ""}`}
              />
              Tải lại
            </button>
          </div>
        </div>

        {/* Plan Tier Filter Strip */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-slate-400">
            Lọc theo gói hiện tại:
          </span>
          {(
            [
              { id: "all" as const, label: "Tất cả gói" },
              { id: "agency" as const, label: "Agency" },
              { id: "pro" as const, label: "Pro" },
              { id: "free" as const, label: "Free" },
            ] as const
          ).map((tierPill) => (
            <button
              key={tierPill.id}
              type="button"
              onClick={() => setPlanFilter(tierPill.id)}
              className={`min-h-[36px] rounded-lg border px-3 py-1.5 font-bold transition md:min-h-0 md:px-2.5 md:py-0.5 ${
                planFilter === tierPill.id
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {tierPill.label}
            </button>
          ))}
        </div>
      </div>

      {migrationPending && (
        <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          Chưa chạy <strong>Migration 006</strong> (`support_reports`) trên Supabase SQL Editor. Hãy chạy SQL migration 006 để bật hộp thư Báo cáo sự cố.
        </div>
      )}

      {error && (
        <div className="m-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {notice && (
        <div className="m-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang tải danh sách báo cáo sự cố...
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="py-16 text-center">
          <LifeBuoy className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-700">
            Chưa có báo cáo sự cố nào phù hợp bộ lọc
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Mọi báo cáo khách gửi từ mục Profile → Báo cáo sự cố sẽ hiện ngay tại đây.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filteredReports.map((r) => {
            const catMeta = SUPPORT_CATEGORY_META[r.category];
            const stMeta = SUPPORT_STATUS_META[r.status];
            const isSaving = savingId === r.id;
            const isDeleting = deletingId === r.id;
            const isConfirmingDelete = confirmDeleteId === r.id;
            return (
              <div key={r.id} className="space-y-3 p-5 hover:bg-slate-50/40">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${stMeta.badgeClass}`}
                      >
                        {stMeta.label}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}
                      >
                        {catMeta.label}
                      </span>
                      {(() => {
                        const liveTier = r.currentPlanTier ?? r.planTier;
                        const hasPlanChanged =
                          Boolean(r.currentPlanTier) &&
                          r.currentPlanTier !== r.planTier;
                        return (
                          <>
                            <span
                              title="Gói hiện tại của tài khoản"
                              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                liveTier === "agency"
                                  ? "bg-indigo-100 text-indigo-800"
                                  : liveTier === "pro"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {liveTier}
                            </span>
                            {hasPlanChanged && (
                              <span
                                title="Gói của tài khoản tại thời điểm gửi báo cáo"
                                className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500"
                              >
                                Lúc gửi: {r.planTier}
                              </span>
                            )}
                          </>
                        );
                      })()}
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                        {r.pagePath}
                      </code>
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {r.title}
                    </h3>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" />
                      {formatExactDateTimeVn(r.createdAt)}
                    </span>
                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleDeleteReport(r.id)}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isDeleting ? "Đang xóa..." : "Xác nhận xóa"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(r.id)}
                        aria-label="Xóa báo cáo sự cố"
                        title="Xóa báo cáo spam / thử nghiệm"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 md:h-7 md:w-7"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Customer Contact Strip */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  <span className="font-bold text-slate-900">{r.userName}</span>
                  <span className="inline-flex items-center gap-1">
                    <Mail className="h-3 w-3 text-slate-400" />
                    {r.userEmail}
                  </span>
                  {r.userPhone && (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <Phone className="h-3 w-3" />
                      {r.userPhone}
                    </span>
                  )}
                  {toSafeExternalHttpUrl(r.userShopeeUrl) && (
                    <a
                      href={toSafeExternalHttpUrl(r.userShopeeUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-orange-700 hover:underline"
                    >
                      Shopee
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {toSafeExternalHttpUrl(r.userTiktokUrl) && (
                    <a
                      href={toSafeExternalHttpUrl(r.userTiktokUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-slate-900 hover:underline"
                    >
                      TikTok Shop
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                <p className="whitespace-pre-wrap rounded-xl border border-slate-100 bg-white p-3 text-xs leading-relaxed text-slate-700">
                  {r.description}
                </p>

                {/* Quick Reply Templates */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400">
                    <Sparkles className="h-3 w-3" />
                    Mẫu trả lời nhanh:
                  </span>
                  {ADMIN_QUICK_REPLIES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() =>
                        setDraftReplies((prev) => ({
                          ...prev,
                          [r.id]: tpl.text,
                        }))
                      }
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 md:min-h-0 md:px-2.5 md:py-1"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                {/* Admin Response Controls */}
                <div className="grid gap-3 pt-1 lg:grid-cols-[1fr_auto]">
                  <textarea
                    rows={2}
                    value={draftReplies[r.id] ?? ""}
                    onChange={(e) =>
                      setDraftReplies((prev) => ({
                        ...prev,
                        [r.id]: e.target.value,
                      }))
                    }
                    placeholder="Viết phản hồi hướng dẫn / xác nhận khắc phục (sẽ hiển thị trực tiếp trong trang Báo cáo của khách)..."
                    className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />

                  {(() => {
                    const trimmedDraftReply = (draftReplies[r.id] ?? "").trim();
                    const savedReply = (r.adminReply ?? "").trim();
                    const hasNewReply = trimmedDraftReply !== savedReply;
                    const draftStatus = draftStatuses[r.id] ?? r.status;
                    const hasAnyChange = hasNewReply || draftStatus !== r.status;
                    const isAlreadyResolvedNoNewReply =
                      r.status === "resolved" && !hasNewReply;
                    return (
                      <div className="flex flex-wrap items-center gap-2 self-end">
                        <select
                          value={draftStatus}
                          onChange={(e) =>
                            setDraftStatuses((prev) => ({
                              ...prev,
                              [r.id]: e.target.value as SupportReportStatus,
                            }))
                          }
                          className="max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-slate-900 focus:outline-none"
                        >
                          <option value="open">Mới tiếp nhận</option>
                          <option value="in_progress">Đang xử lý</option>
                          <option value="resolved">Đã giải quyết</option>
                          <option value="closed">Đã đóng</option>
                        </select>

                        <button
                          type="button"
                          disabled={isSaving || !hasAnyChange}
                          onClick={() => void handleSaveReport(r.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isSaving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          {isSaving ? "Đang lưu..." : "Lưu phản hồi"}
                        </button>

                        <button
                          type="button"
                          disabled={isSaving || isAlreadyResolvedNoNewReply}
                          title={
                            isAlreadyResolvedNoNewReply
                              ? "Báo cáo đã được giải quyết. Nhập phản hồi mới nếu muốn gửi bổ sung."
                              : undefined
                          }
                          onClick={() => void handleSaveReport(r.id, "resolved")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {isAlreadyResolvedNoNewReply
                            ? "Đã giải quyết"
                            : "Gửi & Đã giải quyết"}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
