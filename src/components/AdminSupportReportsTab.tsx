"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import type { SupportReportRecord } from "@/lib/db/types";
import {
  SUPPORT_CATEGORY_META,
  SUPPORT_STATUS_META,
  type SupportReportStatus,
} from "@/lib/profile/validation";
import { formatExactDateTimeVn } from "@/lib/payments/vietqr";

interface AdminSupportReportsTabProps {
  onOpenCountChange?: (openCount: number) => void;
}

export function AdminSupportReportsTab({
  onOpenCountChange,
}: AdminSupportReportsTabProps) {
  const [reports, setReports] = useState<SupportReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | SupportReportStatus>(
    "all"
  );
  const [query, setQuery] = useState("");
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [draftStatuses, setDraftStatuses] = useState<
    Record<string, SupportReportStatus>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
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
      const list = data.reports ?? [];
      setReports(list);
      setMigrationPending(Boolean(data.migrationPending));
      const repliesInit: Record<string, string> = {};
      const statusInit: Record<string, SupportReportStatus> = {};
      for (const r of list) {
        repliesInit[r.id] = r.adminReply ?? "";
        statusInit[r.id] = r.status;
      }
      setDraftReplies(repliesInit);
      setDraftStatuses(statusInit);
      const openCount = list.filter(
        (r) => r.status === "open" || r.status === "in_progress"
      ).length;
      onOpenCountChange?.(openCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi tải báo cáo sự cố.");
    } finally {
      setLoading(false);
    }
  }, [onOpenCountChange]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.userEmail.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q) ||
        r.userPhone.toLowerCase().includes(q)
      );
    });
  }, [reports, statusFilter, query]);

  const handleSaveReport = async (reportId: string) => {
    setSavingId(reportId);
    setError(null);
    try {
      const nextStatus = draftStatuses[reportId] ?? "in_progress";
      const nextReply = draftReplies[reportId] ?? "";
      const res = await fetch(`/api/admin/reports/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          adminReply: nextReply,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Không thể cập nhật báo cáo.");
      }
      setNotice("Đã lưu phản hồi & cập nhật trạng thái báo cáo!");
      window.setTimeout(() => setNotice(null), 3000);
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi cập nhật báo cáo.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Filter & Search Bar */}
      <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center">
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
              className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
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
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tiêu đề, email, SĐT..."
              className="w-full rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadReports()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Tải lại
          </button>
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
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-slate-700">
                        {r.planTier}
                      </span>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                        {r.pagePath}
                      </code>
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {r.title}
                    </h3>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="h-3 w-3" />
                    {formatExactDateTimeVn(r.createdAt)}
                  </span>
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
                  {r.userShopeeUrl && (
                    <a
                      href={r.userShopeeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-orange-700 hover:underline"
                    >
                      Shopee
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {r.userTiktokUrl && (
                    <a
                      href={r.userTiktokUrl}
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
                    placeholder="Viết phản hồi hướng dẫn / xác nhận khắc phục (sẽ hiển thị trực tiếp trong trang Hồ sơ của khách)..."
                    className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />

                  <div className="flex flex-wrap items-center gap-2 self-end">
                    <select
                      value={draftStatuses[r.id] ?? r.status}
                      onChange={(e) =>
                        setDraftStatuses((prev) => ({
                          ...prev,
                          [r.id]: e.target.value as SupportReportStatus,
                        }))
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-slate-900 focus:outline-none"
                    >
                      <option value="open">Mới tiếp nhận</option>
                      <option value="in_progress">Đang xử lý</option>
                      <option value="resolved">Đã giải quyết</option>
                      <option value="closed">Đã đóng</option>
                    </select>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveReport(r.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {isSaving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      {isSaving ? "Đang lưu..." : "Lưu phản hồi"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
