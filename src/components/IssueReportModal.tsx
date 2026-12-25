"use client";

import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  AlertCircle,
  CheckCircle2,
  Send,
  LifeBuoy,
  Loader2,
  Clock,
  MessageSquareText,
  ListChecks,
} from "lucide-react";
import {
  SUPPORT_CATEGORY_META,
  SUPPORT_STATUS_META,
  type SupportReportCategory,
  type SupportReportStatus,
} from "@/lib/profile/validation";
import type { SupportReportRecord, UserProfile } from "@/lib/db/types";
import {
  fetchMySupportReports,
  invalidateMyReportsCache,
  markMySupportRepliesSeenInDb,
  peekCachedMyReports,
  setCachedMyReports,
} from "@/lib/db/audit-service";
import {
  countUnreadUserReplies,
  isUserReplyUnread,
  markUserRepliesSeen,
} from "@/lib/support/inbox-helpers";
import { formatExactDateTimeVn } from "@/lib/payments/vietqr";

interface IssueReportModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  currentPath: string;
  initialTab?: "new" | "mine";
  initialReports?: SupportReportRecord[];
  onReportSubmitted?: (updatedReports: SupportReportRecord[]) => void;
}

const CATEGORY_ORDER: SupportReportCategory[] = [
  "excel_parse",
  "reconcile_math",
  "billing_payment",
  "account_auth",
  "feature_request",
  "other",
];

function getProgressStepIndex(status: SupportReportStatus): number {
  if (status === "open") return 1;
  if (status === "in_progress") return 2;
  return 3; // resolved | closed
}

export function IssueReportModal({
  open,
  onClose,
  profile,
  currentPath,
  initialTab = "new",
  initialReports,
  onReportSubmitted,
}: IssueReportModalProps) {
  const [activeTab, setActiveTab] = useState<"new" | "mine">(initialTab);
  const [category, setCategory] =
    useState<SupportReportCategory>("excel_parse");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const [myReports, setMyReports] = useState<SupportReportRecord[]>(
    () => initialReports ?? peekCachedMyReports() ?? []
  );
  const [loadingMine, setLoadingMine] = useState(false);

  const loadMyReports = useCallback(
    async (force = false): Promise<SupportReportRecord[] | null> => {
      if (!profile) return null;
      if (!peekCachedMyReports() && !(initialReports && initialReports.length > 0)) {
        setLoadingMine(true);
      }
      try {
        const list = await fetchMySupportReports({ forceRefresh: force });
        setMyReports(list);
        return list;
      } finally {
        setLoadingMine(false);
      }
    },
    [profile, initialReports]
  );

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    const seeded = initialReports ?? peekCachedMyReports();
    if (seeded) {
      setMyReports(seeded);
    }
    void loadMyReports(false);
  }, [open, initialTab, initialReports, loadMyReports]);

  useEffect(() => {
    if (!open || activeTab !== "mine" || !profile?.id || myReports.length === 0) {
      return;
    }
    const hasRepliedUnread = myReports.some((r) => isUserReplyUnread(r));
    markUserRepliesSeen(profile.id, myReports);
    if (hasRepliedUnread) {
      void markMySupportRepliesSeenInDb().then(() => {
        const nowIso = new Date().toISOString();
        setMyReports((prev) => {
          const next = prev.map((r) =>
            r.adminReply?.trim()
              ? { ...r, userSeenReplyAt: nowIso }
              : r
          );
          setCachedMyReports(next);
          return next;
        });
      });
    }
  }, [open, activeTab, profile?.id, myReports]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setError(null);
      if (submitted) {
        setSubmitted(false);
        setTitle("");
        setDescription("");
        setCategory("excel_parse");
      }
    }
  }, [open, submitted]);

  if (!open || typeof document === "undefined") return null;

  const unreadRepliesCount = profile?.id
    ? countUnreadUserReplies(profile.id, myReports)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/support-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          title: title.trim(),
          description: description.trim(),
          pagePath: currentPath || "/",
        }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        throw new Error(
          payload.error ?? "Không thể gửi báo cáo sự cố lúc này."
        );
      }
      invalidateMyReportsCache();
      setSubmitted(true);
      const updatedList = await loadMyReports(true);
      if (updatedList) {
        onReportSubmitted?.(updatedList);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Lỗi kết nối khi gửi báo cáo."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/55 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="issue-report-modal-title"
        className="my-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <LifeBuoy className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="issue-report-modal-title"
                className="text-sm font-extrabold text-slate-900"
              >
                Báo cáo sự cố &amp; Phản hồi
              </h2>
              <p className="text-[11px] text-slate-500">
                Gửi trực tiếp Admin &amp; theo dõi tiến độ xử lý ngay tại đây.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 2 Clean Modal Tabs */}
        <div className="flex gap-1 border-b border-slate-100 bg-white px-5 pt-2.5">
          <button
            type="button"
            onClick={() => {
              if (submitted) {
                setSubmitted(false);
                setTitle("");
                setDescription("");
                setError(null);
              }
              setActiveTab("new");
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-bold transition ${
              activeTab === "new"
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            Gửi báo cáo mới
          </button>
          <button
            type="button"
            onClick={() => {
              if (submitted) {
                setSubmitted(false);
                setTitle("");
                setDescription("");
                setError(null);
              }
              setActiveTab("mine");
              void loadMyReports(true);
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-bold transition ${
              activeTab === "mine"
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Báo cáo của tôi ({myReports.length})</span>
            {unreadRepliesCount > 0 && (
              <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                {unreadRepliesCount} mới
              </span>
            )}
          </button>
        </div>

        {/* Tab 1: New Report Form */}
        <div key={activeTab} className="soisan-tab-enter">
        {activeTab === "new" &&
          (submitted ? (
            <div className="space-y-4 px-6 py-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900">
                  Đã gửi báo cáo tới Admin!
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Cảm ơn bạn đã phản hồi. Admin đã nhận được báo cáo kèm thông tin tài khoản của bạn và sẽ kiểm tra xử lý sớm nhất.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setTitle("");
                    setDescription("");
                    setActiveTab("mine");
                    void loadMyReports(true);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Theo dõi trong &quot;Báo cáo của tôi&quot;
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Quay lại làm việc
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Loại sự cố
                </label>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {CATEGORY_ORDER.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`rounded-xl border px-2.5 py-2 text-left text-[11px] font-semibold transition ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {SUPPORT_CATEGORY_META[cat].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Tiêu đề ngắn <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  maxLength={150}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: File Excel Shopee tháng 12 bị thiếu cột phí dịch vụ"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">
                    Mô tả chi tiết <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {description.length}/2000
                  </span>
                </div>
                <textarea
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mô tả bước bạn đã thao tác, mã đơn hàng bị lệch (nếu có) hoặc thông báo lỗi gặp phải để Admin xử lý nhanh nhất..."
                  className="w-full resize-none rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              {profile && (
                <div className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                  Tự động đính kèm:{" "}
                  <strong className="text-slate-700">{profile.email}</strong>
                  {profile.phone ? ` • ${profile.phone}` : ""} • Gói{" "}
                  <strong className="uppercase text-slate-700">
                    {profile.planTier}
                  </strong>{" "}
                  • Trang{" "}
                  <code className="text-slate-700">{currentPath || "/"}</code>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {submitting ? "Đang gửi..." : "Gửi báo cáo cho Admin"}
                </button>
              </div>
            </form>
          ))}

        {/* Tab 2: My Submitted Reports */}
        {activeTab === "mine" && (
          <div className="space-y-3 p-5">
            {loadingMine && myReports.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải lịch sử báo cáo...
              </div>
            ) : myReports.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 py-10 text-center">
                <LifeBuoy className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-xs font-bold text-slate-700">
                  Bạn chưa gửi báo cáo sự cố nào
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Khi gặp lỗi đọc file hay góp ý tính năng, bạn có thể gửi ngay ở tab bên cạnh.
                </p>
              </div>
            ) : (
              myReports.map((r) => {
                const catMeta = SUPPORT_CATEGORY_META[r.category];
                const stMeta = SUPPORT_STATUS_META[r.status];
                const step = getProgressStepIndex(r.status);
                return (
                  <div
                    key={r.id}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${stMeta.badgeClass}`}
                        >
                          {stMeta.label}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}
                        >
                          {catMeta.label}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                        <Clock className="h-3 w-3" />
                        {formatExactDateTimeVn(r.createdAt)}
                      </span>
                    </div>

                    <h3 className="text-xs font-extrabold text-slate-900">
                      {r.title}
                    </h3>

                    {/* Compact 3-Step Timeline */}
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 text-white">
                        1. Đã gửi
                      </span>
                      <span className="text-slate-300">→</span>
                      <span
                        className={`rounded-md px-2 py-0.5 ${
                          step >= 2
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        2. Đang xử lý
                      </span>
                      <span className="text-slate-300">→</span>
                      <span
                        className={`rounded-md px-2 py-0.5 ${
                          step >= 3
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        3. Đã giải quyết
                      </span>
                    </div>

                    <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-700">
                      {r.description}
                    </p>

                    {r.adminReply ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-800">
                          <span className="inline-flex items-center gap-1">
                            <MessageSquareText className="h-3.5 w-3.5" />
                            Phản hồi từ Admin SoiSàn
                          </span>
                          {r.repliedAt && (
                            <span className="text-[10px] font-medium text-emerald-700">
                              {formatExactDateTimeVn(r.repliedAt)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-emerald-950">
                          {r.adminReply}
                        </p>
                      </div>
                    ) : (
                      <p className="text-[11px] italic text-slate-400">
                        Đang chờ Admin kiểm tra và phản hồi...
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
        </div>
      </div>
    </div>,
    document.body
  );
}
