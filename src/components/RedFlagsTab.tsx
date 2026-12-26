"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Copy,
  Check,
  FileWarning,
  ShieldAlert,
  CheckCircle2,
  Lock,
  Clock,
  Eye,
  FileSpreadsheet,
  ListChecks,
  AlarmClock,
  Package,
  ArrowRight,
  Info,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import {
  buildBulkOrderIdListText,
  describeClaimTicketPanelState,
  describeRedFlagsEmptyFilter,
  exportBulkClaimExcel,
  selectClaimableOrders,
  type RedFlagsFilterKey,
} from "@/lib/reconcile/bulk-claim";
import {
  CLAIM_WINDOW_OPTIONS,
  DEFAULT_CLAIM_WINDOW_DAYS,
  formatIsoDateVi,
  getClaimOrderKey,
  summarizeClaimDeadlines,
  type ClaimWindowDays,
} from "@/lib/reconcile/claim-deadline";
import {
  generateClaimTicket,
  generateOverdueUnsettledTicket,
} from "@/lib/reconcile/ticket-templates";
import {
  getTicketStatusLabel,
  TICKET_STATUS_META,
  type TicketStatus,
} from "@/lib/db/types";
import { PaginationBar } from "@/components/PaginationBar";
import { useLocale } from "@/components/LocaleProvider";

const FLAGS_PAGE_SIZE = 30;
const OVERDUE_PAGE_SIZE = 20;
import type {
  FlagCode,
  FlagSeverity,
  Platform,
  ReconciledOrder,
  UnsettledCrossCheckResult,
} from "@/lib/reconcile/types";

interface RedFlagsTabProps {
  platform: Platform;
  flaggedOrders: ReconciledOrder[];
  adjustmentOrders?: ReconciledOrder[];
  unsettledResult?: UnsettledCrossCheckResult | null;
  onSelectOrder?: (order: ReconciledOrder) => void;
  ticketStatusByOrderId?: Record<string, TicketStatus>;
  canTrackTicketStatus?: boolean;
  onUpdateTicketStatus?: (orderId: string, status: TicketStatus) => void;
  initialDeadlineFilter?: boolean;
  claimWindowDays?: ClaimWindowDays;
  onChangeClaimWindowDays?: (days: ClaimWindowDays) => void;
  missingCogsSkuCount?: number;
  onJumpToSkus?: () => void;
}

type FilterKey = RedFlagsFilterKey;

const FILTER_OPTIONS: { code: FlagCode | "ALL"; labelVi: string; labelEn: string }[] = [
  { code: "ALL", labelVi: "Tất cả cờ đỏ", labelEn: "All Red Flags" },
  { code: "PAYOUT_MISMATCH", labelVi: "Lệch tiền sàn trả", labelEn: "Payout Mismatch" },
  { code: "RETURN_FEE_LEAK", labelVi: "Đơn hoàn chưa hoàn phí", labelEn: "Unrefunded Return Fees" },
  { code: "NEGATIVE_PAYOUT", labelVi: "Âm tiền về ví", labelEn: "Negative Payout" },
  { code: "NEGATIVE_PROFIT", labelVi: "Đơn bán lỗ", labelEn: "Losing Orders" },
  { code: "SHIPPING_OVERCHARGE", labelVi: "Lệch phí ship", labelEn: "Shipping Overcharge" },
  { code: "HIGH_FEE_RATIO", labelVi: "Phí sàn + Aff cao", labelEn: "High Fees + Aff" },
];

const SEVERITY_BADGE: Record<FlagSeverity, string> = {
  critical: "bg-rose-100 text-rose-800 border-rose-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  medium: "bg-amber-100 text-amber-800 border-amber-200",
  info: "bg-slate-100 text-slate-700 border-slate-200",
};

export function RedFlagsTab({
  platform,
  flaggedOrders,
  adjustmentOrders = [],
  unsettledResult,
  onSelectOrder,
  ticketStatusByOrderId,
  canTrackTicketStatus = true,
  onUpdateTicketStatus,
  initialDeadlineFilter = false,
  claimWindowDays: controlledClaimWindowDays,
  onChangeClaimWindowDays,
  missingCogsSkuCount = 0,
  onJumpToSkus,
}: RedFlagsTabProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const [selectedFilter, setSelectedFilter] = useState<FilterKey>(() =>
    initialDeadlineFilter ? "DEADLINE_SOON" : "ALL"
  );
  const [internalClaimWindowDays, setInternalClaimWindowDays] =
    useState<ClaimWindowDays>(DEFAULT_CLAIM_WINDOW_DAYS);
  const claimWindowDays = controlledClaimWindowDays ?? internalClaimWindowDays;
  const setClaimWindowDays = (next: ClaimWindowDays) => {
    setInternalClaimWindowDays(next);
    onChangeClaimWindowDays?.(next);
  };
  const [page, setPage] = useState(1);
  const [overduePage, setOverduePage] = useState(1);
  const [copied, setCopied] = useState(false);
  const [copiedIds, setCopiedIds] = useState(false);
  const [copiedDeadlineTicket, setCopiedDeadlineTicket] = useState(false);
  const [exportingClaim, setExportingClaim] = useState(false);
  const [onlyOpenTickets, setOnlyOpenTickets] = useState(true);
  const [copiedOverdue, setCopiedOverdue] = useState(false);

  useEffect(() => {
    if (initialDeadlineFilter) {
      setSelectedFilter("DEADLINE_SOON");
    }
  }, [initialDeadlineFilter]);

  useEffect(() => {
    setPage(1);
  }, [selectedFilter, claimWindowDays, flaggedOrders, adjustmentOrders]);

  const hasTicketTracking = Boolean(ticketStatusByOrderId);
  const overdueOrders = unsettledResult?.overdueOrders ?? [];

  useEffect(() => {
    setOverduePage(1);
  }, [overdueOrders]);

  const pagedOverdueOrders = useMemo(() => {
    const start = (overduePage - 1) * OVERDUE_PAGE_SIZE;
    return overdueOrders.slice(start, start + OVERDUE_PAGE_SIZE);
  }, [overdueOrders, overduePage]);

  // Single-pass O(N) count for all filter pills (avoids 7x .filter() on every render)
  const flagCountsByCode = useMemo(() => {
    const counts: Record<string, number> = { ALL: flaggedOrders.length };
    for (const o of flaggedOrders) {
      for (const f of o.flags) {
        counts[f.code] = (counts[f.code] ?? 0) + 1;
      }
    }
    return counts;
  }, [flaggedOrders]);

  const deadlineSummary = useMemo(
    () =>
      summarizeClaimDeadlines(flaggedOrders, {
        ticketStatusByOrderId,
        windowDays: claimWindowDays,
        locale,
      }),
    [flaggedOrders, ticketStatusByOrderId, claimWindowDays, locale]
  );

  // If pre-selected DEADLINE_SOON has 0 active orders (e.g. user resolved them all), fall back cleanly to ALL
  useEffect(() => {
    if (
      selectedFilter === "DEADLINE_SOON" &&
      deadlineSummary.activeDeadlineOrders.length === 0
    ) {
      setSelectedFilter("ALL");
    }
  }, [selectedFilter, deadlineSummary.activeDeadlineOrders.length]);

  const visibleOrders = useMemo(() => {
    if (selectedFilter === "ADJUSTMENTS") return adjustmentOrders;
    if (selectedFilter === "DEADLINE_SOON") {
      return deadlineSummary.activeDeadlineOrders;
    }
    if (selectedFilter === "ALL") return flaggedOrders;
    return flaggedOrders.filter((o) =>
      o.flags.some((f) => f.code === selectedFilter)
    );
  }, [
    flaggedOrders,
    adjustmentOrders,
    selectedFilter,
    deadlineSummary.activeDeadlineOrders,
  ]);

  const pagedOrders = useMemo(() => {
    const start = (page - 1) * FLAGS_PAGE_SIZE;
    return visibleOrders.slice(start, start + FLAGS_PAGE_SIZE);
  }, [visibleOrders, page]);

  const recoveryStats = useMemo(() => {
    if (!ticketStatusByOrderId) return null;
    let submittedCount = 0;
    let refundedCount = 0;
    let refundedAmount = 0;
    for (const o of flaggedOrders) {
      const st = ticketStatusByOrderId[o.orderId] ?? "open";
      if (st === "submitted") submittedCount++;
      if (st === "refunded") {
        refundedCount++;
        refundedAmount += o.estimatedLeakAmount;
      }
    }
    return { submittedCount, refundedCount, refundedAmount };
  }, [flaggedOrders, ticketStatusByOrderId]);

  const activeFlagFilter =
    selectedFilter === "ALL" ||
    selectedFilter === "ADJUSTMENTS" ||
    selectedFilter === "DEADLINE_SOON"
      ? undefined
      : selectedFilter;

  const claimOrders = useMemo(() => {
    if (selectedFilter === "DEADLINE_SOON") {
      return deadlineSummary.activeDeadlineOrders;
    }
    return selectClaimableOrders({
      flaggedOrders,
      filterCode: activeFlagFilter,
      ticketStatusByOrderId,
      onlyOpenTickets: hasTicketTracking && onlyOpenTickets,
    });
  }, [
    selectedFilter,
    deadlineSummary.activeDeadlineOrders,
    flaggedOrders,
    activeFlagFilter,
    ticketStatusByOrderId,
    hasTicketTracking,
    onlyOpenTickets,
  ]);

  const allClaimableCount = useMemo(
    () =>
      selectClaimableOrders({
        flaggedOrders,
        ticketStatusByOrderId,
        onlyOpenTickets: hasTicketTracking && onlyOpenTickets,
      }).length,
    [flaggedOrders, ticketStatusByOrderId, hasTicketTracking, onlyOpenTickets]
  );

  const emptyFilterView = useMemo(
    () =>
      visibleOrders.length === 0 &&
      (flaggedOrders.length > 0 || adjustmentOrders.length > 0)
        ? describeRedFlagsEmptyFilter({
            filter: selectedFilter,
            missingCogsSkuCount,
            locale,
          })
        : null,
    [
      visibleOrders.length,
      flaggedOrders.length,
      adjustmentOrders.length,
      selectedFilter,
      missingCogsSkuCount,
      locale,
    ]
  );

  const claimPanelState = useMemo(
    () =>
      describeClaimTicketPanelState({
        filter: selectedFilter,
        claimableCount: claimOrders.length,
        allClaimableCount,
        hasTicketTracking,
        onlyOpenTickets,
        locale,
      }),
    [
      selectedFilter,
      claimOrders.length,
      allClaimableCount,
      hasTicketTracking,
      onlyOpenTickets,
      locale,
    ]
  );

  const deadlineTicket = useMemo(
    () =>
      deadlineSummary.activeDeadlineOrders.length > 0
        ? generateClaimTicket(
            platform,
            deadlineSummary.activeDeadlineOrders,
            undefined,
            locale
          )
        : null,
    [platform, deadlineSummary.activeDeadlineOrders, locale]
  );

  const ticket = useMemo(
    () => generateClaimTicket(platform, claimOrders, activeFlagFilter, locale),
    [platform, claimOrders, activeFlagFilter, locale]
  );

  const overdueTicket = useMemo(
    () =>
      overdueOrders.length > 0
        ? generateOverdueUnsettledTicket(platform, overdueOrders, locale)
        : null,
    [platform, overdueOrders, locale]
  );

  const copyToClipboard = async (
    fullText: string,
    onDone: (v: boolean) => void
  ) => {
    try {
      await navigator.clipboard.writeText(fullText);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = fullText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    onDone(true);
    setTimeout(() => onDone(false), 2500);
  };

  if (
    flaggedOrders.length === 0 &&
    overdueOrders.length === 0 &&
    adjustmentOrders.length === 0
  ) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-10 text-center">
        <p className="text-base font-bold text-emerald-800">
          {isEn
            ? "Great! No Red-Flagged orders were detected in this period."
            : "Tuyệt vời! Không phát hiện đơn hàng nào bị gắn Cờ Đỏ trong kỳ này."}
        </p>
        <p className="mt-1 text-xs text-emerald-700">
          {isEn
            ? "Make sure you enter full SKU COGS in Tab 2 to accurately detect net-loss orders."
            : "Hãy chắc chắn bạn đã nhập đầy đủ giá vốn SKU ở Tab 2 để phát hiện chính xác các đơn bán lỗ."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Feature #4 (OPEN TO FREE / PRO / AGENCY): Overdue >15-day Unsettled Orders Alert & Claim Panel */}
      {overdueOrders.length > 0 && overdueTicket && (
        <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/60 p-5 shadow-xs space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-rose-950">
                    {isEn
                      ? `Delivered >15 days ago but NOT YET SETTLED (${overdueOrders.length} orders — ${formatVnd(unsettledResult?.overdueHeldAmount ?? 0, locale)})`
                      : `Đơn đã giao thành công quá 15 ngày nhưng CHƯA VỀ TIỀN (${overdueOrders.length} đơn — ${formatVnd(unsettledResult?.overdueHeldAmount ?? 0, locale)})`}
                  </h3>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                    {isEn ? "FREE FEATURE" : "TÍNH NĂNG MIỄN PHÍ"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-rose-800">
                  {isEn
                    ? `These orders appear as Completed/Delivered in your Order Report for over ${unsettledResult?.overdueThresholdDays ?? 15} days but are completely missing from your Settlement Report.`
                    : `Các mã đơn dưới đây có trạng thái Hoàn thành / Đã giao trong File Đơn hàng quá ${unsettledResult?.overdueThresholdDays ?? 15} ngày nhưng hoàn toàn vắng mặt trong File Quyết toán.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                void copyToClipboard(
                  `${overdueTicket.title}\n\n${overdueTicket.body}`,
                  setCopiedOverdue
                )
              }
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700"
            >
              {copiedOverdue ? (
                <>
                  <Check className="h-4 w-4" />
                  {isEn ? "Copied Payout Release Ticket!" : "Đã Copy Ticket đòi giải ngân!"}
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  {isEn ? "Copy Payout Ticket (>15d)" : "Copy Ticket đòi giải ngân (>15 ngày)"}
                </>
              )}
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-rose-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-rose-100 bg-rose-50/80 text-[11px] font-bold uppercase text-rose-900">
                <tr>
                  <th className="px-4 py-2.5">{isEn ? "Held Order ID" : "Mã đơn bị giam"}</th>
                  <th className="px-4 py-2.5">{isEn ? "SKU / Product" : "SKU / Sản phẩm"}</th>
                  <th className="px-4 py-2.5">{isEn ? "Status" : "Trạng thái"}</th>
                  <th className="px-4 py-2.5">{isEn ? "Delivered Date" : "Ngày giao xong"}</th>
                  <th className="px-4 py-2.5 text-right">{isEn ? "Days Overdue" : "Số ngày quá hạn"}</th>
                  <th className="px-4 py-2.5 text-right">{isEn ? "Held Value" : "Giá trị đơn treo"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rose-100">
                {pagedOverdueOrders.map((item) => (
                  <tr key={item.orderId} className="hover:bg-rose-50/40">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">
                      {item.orderId}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-800">
                        {item.skuCode}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {item.productName}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        {item.orderStatus}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {item.deliveredDate || item.orderDate || "N/A"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-extrabold text-rose-700 tabular-nums">
                        {isEn ? `${item.daysSinceDelivered} days` : `${item.daysSinceDelivered} ngày`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-extrabold text-rose-700 tabular-nums">
                      {formatVnd(item.estimatedAmount, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <PaginationBar
              currentPage={overduePage}
              totalItems={overdueOrders.length}
              pageSize={OVERDUE_PAGE_SIZE}
              itemUnit={isEn ? "held orders" : "đơn bị giam"}
              onPageChange={setOverduePage}
            />
          </div>
        </div>
      )}

      {/* Recovery progress bar for saved sessions */}
      {recoveryStats && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
            <div className="font-semibold text-slate-500">
              {isEn ? "Total Red Flag Orders" : "Tổng đơn cờ đỏ"}
            </div>
            <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
              {isEn ? `${flaggedOrders.length} orders` : `${flaggedOrders.length} đơn`}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs">
            <div className="font-semibold text-amber-800">
              {isEn ? "Submitted to Platform" : "Đã gửi Ticket lên sàn"}
            </div>
            <div className="mt-1 text-lg font-extrabold text-amber-900 tabular-nums">
              {isEn ? `${recoveryStats.submittedCount} orders` : `${recoveryStats.submittedCount} đơn`}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
            <div className="flex items-center gap-1 font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {isEn ? "Recovered Successfully" : "Đã đòi lại thành công"}
            </div>
            <div className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(recoveryStats.refundedAmount, locale)}{" "}
              <span className="text-xs font-medium">
                ({isEn ? `${recoveryStats.refundedCount} orders` : `${recoveryStats.refundedCount} đơn`})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Claim Deadline Tracker ("Đua hạn 7 ngày / 14 ngày") */}
      {(deadlineSummary.activeDeadlineOrders.length > 0 ||
        deadlineSummary.expiredOrders.length > 0) && (
        <div
          className={`rounded-2xl border p-4 shadow-xs sm:p-5 ${
            deadlineSummary.urgentOrders.length > 0
              ? "border-rose-300 bg-rose-50/70"
              : deadlineSummary.activeDeadlineOrders.length > 0
                ? "border-amber-300 bg-amber-50/70"
                : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlarmClock
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  deadlineSummary.urgentOrders.length > 0
                    ? "text-rose-600"
                    : deadlineSummary.activeDeadlineOrders.length > 0
                      ? "text-amber-700"
                      : "text-slate-500"
                }`}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {deadlineSummary.activeDeadlineOrders.length > 0 ? (
                      isEn ? (
                        <>
                          Claim Deadline (
                          <span className="inline-block min-w-[2ch] text-center">
                            {claimWindowDays}
                          </span>{" "}
                          days): {deadlineSummary.activeDeadlineOrders.length} orders need urgent filing
                        </>
                      ) : (
                        <>
                          Đua hạn khiếu nại (
                          <span className="inline-block min-w-[2ch] text-center">
                            {claimWindowDays}
                          </span>{" "}
                          ngày): Có {deadlineSummary.activeDeadlineOrders.length}{" "}
                          đơn cần gửi sớm
                        </>
                      )
                    ) : isEn ? (
                      <>
                        Claim Window (
                        <span className="inline-block min-w-[2ch] text-center">
                          {claimWindowDays}
                        </span>{" "}
                        days): {deadlineSummary.expiredOrders.length} red-flag orders passed the {claimWindowDays}-day mark
                      </>
                    ) : (
                      <>
                        Hạn khiếu nại (
                        <span className="inline-block min-w-[2ch] text-center">
                          {claimWindowDays}
                        </span>{" "}
                        ngày): {deadlineSummary.expiredOrders.length} đơn cờ đỏ
                        đã quá mốc {claimWindowDays} ngày
                      </>
                    )}
                  </h3>
                  {deadlineSummary.urgentOrders.length > 0 && (
                    <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                      {isEn
                        ? `Urgent ≤2d: ${deadlineSummary.urgentOrders.length}`
                        : `Khẩn ≤2 ngày: ${deadlineSummary.urgentOrders.length} đơn`}
                    </span>
                  )}
                  {deadlineSummary.activeDeadlineOrders.length > 0 && (
                    <span className="rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-rose-700 tabular-nums">
                      {isEn ? "Est. " : "Ước tính "}
                      {formatVnd(deadlineSummary.activeAmount, locale)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-700 tabular-nums">
                  {deadlineSummary.activeDeadlineOrders.length > 0 ? (
                    isEn ? (
                      <>
                        Calculated from <strong>Settlement Date</strong> (auto-hides submitted/refunded tickets).{" "}
                        {deadlineSummary.nearestDaysRemaining === 0
                          ? "Orders are due TODAY — copy the claim ticket and submit now!"
                          : `Nearest deadline has ${deadlineSummary.nearestDaysRemaining} day(s) left before the claim portal closes.`}
                      </>
                    ) : (
                      <>
                        Tính theo mốc <strong>Ngày quyết toán</strong> (tự ẩn đơn đã gửi Ticket / đã hoàn tiền).{" "}
                        {deadlineSummary.nearestDaysRemaining === 0
                          ? "Có đơn hết hạn ngay hôm nay — nên copy mẫu Ticket gửi sàn liền!"
                          : `Đơn gấp nhất còn ${deadlineSummary.nearestDaysRemaining} ngày trước khi sàn đóng cổng khiếu nại.`}
                      </>
                    )
                  ) : isEn ? (
                    <>
                      All claimable orders in this period have passed the {claimWindowDays}-day settlement window. You can switch the reference window or still submit a support ticket.
                    </>
                  ) : (
                    <>
                      Toàn bộ đơn có thể khiếu nại trong kỳ này đã qua mốc{" "}
                      {claimWindowDays} ngày từ ngày quyết toán. Bạn vẫn có thể
                      đổi mốc đối chiếu hoặc gửi Ticket kiểm tra với sàn.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* 7-day / 14-day window toggle (fixed equal widths prevent horizontal shift) */}
              <div
                role="group"
                aria-label={isEn ? "Select claim deadline window" : "Chọn khung hạn khiếu nại"}
                className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5"
              >
                {CLAIM_WINDOW_OPTIONS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={claimWindowDays === days}
                    onClick={() => setClaimWindowDays(days)}
                    className={`min-h-[34px] w-[72px] whitespace-nowrap rounded-lg px-2 py-1 text-center text-xs font-bold tabular-nums transition-colors ${
                      claimWindowDays === days
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {isEn ? `${days} days` : `${days} ngày`}
                  </button>
                ))}
              </div>

              {deadlineSummary.activeDeadlineOrders.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFilter((prev) =>
                        prev === "DEADLINE_SOON" ? "ALL" : "DEADLINE_SOON"
                      )
                    }
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      selectedFilter === "DEADLINE_SOON"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    <AlarmClock className="h-3.5 w-3.5" />
                    {selectedFilter === "DEADLINE_SOON"
                      ? isEn
                        ? "Filtering expiring soon"
                        : "Đang lọc đơn sắp hết hạn"
                      : isEn
                        ? `Filter expiring (${deadlineSummary.activeDeadlineOrders.length})`
                        : `Lọc đơn sắp hết hạn (${deadlineSummary.activeDeadlineOrders.length})`}
                  </button>

                  {deadlineTicket && (
                    <button
                      type="button"
                      onClick={() =>
                        void copyToClipboard(
                          `${deadlineTicket.title}\n\n${deadlineTicket.body}`,
                          setCopiedDeadlineTicket
                        )
                      }
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700"
                    >
                      {copiedDeadlineTicket ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          {isEn ? "Copied Urgent Ticket!" : "Đã Copy Ticket khẩn!"}
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          {isEn ? "Copy Urgent Ticket" : "Copy Ticket khẩn cấp"}
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Filter Pills */}
      {(flaggedOrders.length > 0 || adjustmentOrders.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {deadlineSummary.activeDeadlineOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedFilter("DEADLINE_SOON")}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition sm:min-h-0 ${
                  selectedFilter === "DEADLINE_SOON"
                    ? "border-rose-700 bg-rose-600 text-white"
                    : "border-rose-200 bg-rose-50/70 text-rose-800 hover:bg-rose-100"
                }`}
              >
                <AlarmClock className="h-3.5 w-3.5" />
                <span>
                  {isEn
                    ? `Expiring soon (≤${claimWindowDays}d)`
                    : `Sắp hết hạn (≤${claimWindowDays} ngày)`}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                    selectedFilter === "DEADLINE_SOON"
                      ? "bg-white/20 text-white"
                      : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {deadlineSummary.activeDeadlineOrders.length}
                </span>
              </button>
            )}

            {FILTER_OPTIONS.map((opt) => {
              const count = flagCountsByCode[opt.code] ?? 0;

              const active = selectedFilter === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setSelectedFilter(opt.code)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>{isEn ? opt.labelEn : opt.labelVi}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}

            {adjustmentOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedFilter("ADJUSTMENTS")}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  selectedFilter === "ADJUSTMENTS"
                    ? "border-indigo-700 bg-indigo-700 text-white"
                    : "border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100"
                }`}
              >
                <span>{isEn ? "Adjustments / Penalties" : "Đền bù / Phạt ngoài đơn"}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                    selectedFilter === "ADJUSTMENTS"
                      ? "bg-white/20 text-white"
                      : "bg-indigo-100 text-indigo-800"
                  }`}
                >
                  {adjustmentOrders.length}
                </span>
              </button>
            )}
          </div>

          {onSelectOrder && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <Eye className="h-3.5 w-3.5 text-slate-400" />
              {isEn
                ? "Click any order row to inspect full fee & profit breakdown"
                : "Bấm vào dòng đơn bất kỳ để mở phiếu bóc tách chi tiết"}
            </span>
          )}
        </div>
      )}

      {/* Table of Flagged / Adjustment Orders (or Contextual Empty Filter Guidance) */}
      {visibleOrders.length === 0 && emptyFilterView && (
        <div
          className={`rounded-2xl border p-5 shadow-xs ${
            emptyFilterView.tone === "amber"
              ? "border-amber-200 bg-amber-50/70"
              : emptyFilterView.tone === "emerald"
                ? "border-emerald-200 bg-emerald-50/50"
                : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              {emptyFilterView.tone === "amber" ? (
                <Package className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              ) : emptyFilterView.tone === "emerald" ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              ) : (
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
              )}
              <div>
                <h3
                  className={`text-sm font-extrabold ${
                    emptyFilterView.tone === "amber"
                      ? "text-amber-950"
                      : emptyFilterView.tone === "emerald"
                        ? "text-emerald-950"
                        : "text-slate-900"
                  }`}
                >
                  {emptyFilterView.title}
                </h3>
                <p
                  className={`mt-1 text-xs leading-relaxed ${
                    emptyFilterView.tone === "amber"
                      ? "text-amber-900"
                      : emptyFilterView.tone === "emerald"
                        ? "text-emerald-900"
                        : "text-slate-600"
                  }`}
                >
                  {emptyFilterView.description}
                </p>
              </div>
            </div>

            {emptyFilterView.showJumpToSkus && onJumpToSkus && (
              <button
                type="button"
                onClick={onJumpToSkus}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700 sm:min-h-0"
              >
                <Package className="h-3.5 w-3.5" />
                {isEn ? "Enter SKU COGS in Tab 2" : "Nhập Giá vốn SKU ở Tab 2"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {visibleOrders.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto [contain:layout_style]">
            <table
              className={`w-full table-fixed text-left text-xs ${
                hasTicketTracking ? "min-w-[1060px]" : "min-w-[920px]"
              }`}
            >
              <colgroup>
                <col className="w-[172px]" />
                <col className="w-[148px]" />
                <col className="w-[96px]" />
                <col className="w-[96px]" />
                <col className="w-[102px]" />
                <col className="w-[98px]" />
                <col className="w-[106px]" />
                <col />
                {hasTicketTracking && <col className="w-[146px]" />}
              </colgroup>
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3">
                    {isEn ? "Order ID / Date" : "Mã đơn / Ngày"}
                  </th>
                  <th className="whitespace-nowrap px-4 py-3">
                    {isEn ? "SKU / Status" : "SKU / Trạng thái"}
                  </th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">GMV</th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">
                    {isEn ? "Fees + Aff" : "Phí + Aff"}
                  </th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">
                    {isEn ? "Net Payout" : "Thực nhận"}
                  </th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">
                    {isEn ? "Net Profit" : "Lãi ròng"}
                  </th>
                  <th className="whitespace-nowrap px-3 py-3 text-right">
                    {isEn ? "Est. Diff" : "Ước tính lệch"}
                  </th>
                  <th className="px-4 py-3">
                    {isEn ? "Red Flag Details / Breakdown" : "Chi tiết Cờ Đỏ / Diễn giải"}
                  </th>
                  {hasTicketTracking && (
                    <th className="whitespace-nowrap px-4 py-3">
                      {isEn ? "Ticket Status" : "Tiến độ Ticket"}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedOrders.map((order, idx) => {
                  const status: TicketStatus =
                    ticketStatusByOrderId?.[order.orderId] ?? "open";
                  const deadlineInfo = deadlineSummary.deadlineByOrderKey.get(
                    getClaimOrderKey(order)
                  );
                  return (
                    <tr
                      key={`${order.orderId}::${order.skuCode}::${(page - 1) * FLAGS_PAGE_SIZE + idx}`}
                      onClick={() => onSelectOrder?.(order)}
                      className={
                        onSelectOrder
                          ? "cursor-pointer hover:bg-rose-50/40"
                          : "hover:bg-rose-50/30"
                      }
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span
                            title={order.orderId}
                            className="truncate underline decoration-slate-300 underline-offset-2"
                          >
                            {order.orderId}
                          </span>
                        </div>
                        <div className="mt-0.5 font-sans text-[11px] font-normal text-slate-400 tabular-nums">
                          {order.settlementDate || order.orderDate || "N/A"}
                        </div>
                        {deadlineInfo && (
                          <div className="mt-1">
                            <span
                              title={
                                isEn
                                  ? `Est. deadline (${deadlineInfo.windowDays}d from ${deadlineInfo.anchorLabel}): ${formatIsoDateVi(deadlineInfo.deadlineDate, locale)}`
                                  : `Hạn dự kiến (${deadlineInfo.windowDays} ngày từ ${deadlineInfo.anchorLabel}): ${formatIsoDateVi(deadlineInfo.deadlineDate, locale)}`
                              }
                              className={`inline-flex w-[136px] items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-sans text-[11px] font-bold tabular-nums ${
                                deadlineInfo.tier === "urgent"
                                  ? "bg-rose-600 text-white"
                                  : deadlineInfo.tier === "soon"
                                    ? "border border-amber-300 bg-amber-100 text-amber-900"
                                    : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              <AlarmClock className="h-3 w-3 shrink-0" />
                              {deadlineInfo.shortLabel}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div
                          title={order.skuCode}
                          className="truncate font-semibold text-slate-800"
                        >
                          {order.skuCode}
                        </div>
                        <div
                          title={order.rawStatus}
                          className="mt-0.5 truncate text-[11px] text-slate-500"
                        >
                          {order.rawStatus}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                        {formatVnd(order.gmv, locale)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-orange-700">
                        {formatVnd(order.totalFeesWithAffiliate, locale)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums ${
                          order.netPayout < 0 ? "text-rose-600" : "text-slate-900"
                        }`}
                      >
                        {formatVnd(order.netPayout, locale)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums ${
                          order.netProfit < 0
                            ? "text-rose-600"
                            : "text-emerald-700"
                        }`}
                      >
                        {formatVnd(order.netProfit, locale)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-extrabold tabular-nums text-rose-700">
                        {order.estimatedLeakAmount > 0
                          ? formatVnd(order.estimatedLeakAmount, locale)
                          : "-"}
                      </td>
                      <td className="px-4 py-3">
                        {order.orderStatus === "adjustment" &&
                        order.flags.filter((f) => f.code !== "MISSING_COGS")
                          .length === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                            {isEn
                              ? "Standalone adjustment / compensation"
                              : "Khoản đền bù / điều chỉnh ngoài đơn"}
                          </span>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            {order.flags
                              .filter((f) => f.code !== "MISSING_COGS")
                              .map((flag) => (
                                <div key={flag.code} className="space-y-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_BADGE[flag.severity]}`}
                                  >
                                    {flag.severity === "critical" ? (
                                      <ShieldAlert className="h-3 w-3" />
                                    ) : (
                                      <AlertTriangle className="h-3 w-3" />
                                    )}
                                    {flag.title}
                                  </span>
                                  <p className="text-[11px] text-slate-500">
                                    {flag.detail}
                                  </p>
                                </div>
                              ))}
                          </div>
                        )}
                      </td>
                      {hasTicketTracking && (
                        <td
                          className="px-4 py-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canTrackTicketStatus && onUpdateTicketStatus ? (
                            <select
                              value={status}
                              onChange={(e) =>
                                onUpdateTicketStatus(
                                  order.orderId,
                                  e.target.value as TicketStatus
                                )
                              }
                              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold focus:outline-none ${TICKET_STATUS_META[status].badgeClass}`}
                            >
                              {(
                                Object.keys(
                                  TICKET_STATUS_META
                                ) as TicketStatus[]
                              ).map((st) => (
                                <option
                                  key={st}
                                  value={st}
                                  className="bg-white text-slate-900"
                                >
                                  {getTicketStatusLabel(st, locale)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <Link
                              href="/pricing"
                              prefetch={false}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                            >
                              <Lock className="h-3 w-3" />
                              {isEn ? "Unlock Pro" : "Mở khóa Pro"}
                            </Link>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={page}
            totalItems={visibleOrders.length}
            pageSize={FLAGS_PAGE_SIZE}
            itemUnit={isEn ? "orders" : "đơn"}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Claim Ticket Generator Panel + Bulk Claim Pack */}
      {flaggedOrders.length > 0 && claimPanelState.mode !== "show_ticket" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <h3 className="text-xs font-bold text-slate-900 sm:text-sm">
                  {claimPanelState.title}
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  {claimPanelState.description}
                </p>
                {claimPanelState.mode === "empty_claimable" &&
                  hasTicketTracking && (
                    <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={onlyOpenTickets}
                        onChange={(e) => setOnlyOpenTickets(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
                      />
                      <span>
                        {isEn
                          ? 'Only bundle "Not Submitted" orders (avoid duplicate claims)'
                          : 'Chỉ gom đơn "Chưa gửi Ticket" (tránh gửi trùng đơn đã đòi)'}
                      </span>
                    </label>
                  )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {claimPanelState.showJumpToSkus &&
                onJumpToSkus &&
                !emptyFilterView?.showJumpToSkus && (
                <button
                  type="button"
                  onClick={onJumpToSkus}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-50 sm:min-h-0"
                >
                  <Package className="h-3.5 w-3.5" />
                  {isEn ? "Open Tab 2 COGS & Pricing" : "Mở Tab 2 Định giá & Giá vốn"}
                </button>
              )}
              {claimPanelState.showSwitchToAllClaimable && (
                <button
                  type="button"
                  onClick={() => setSelectedFilter("ALL")}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 sm:min-h-0"
                >
                  {isEn
                    ? `Switch to "All Red Flags" for Ticket (${allClaimableCount})`
                    : `Về "Tất cả cờ đỏ" tạo Ticket (${allClaimableCount})`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {flaggedOrders.length > 0 && claimPanelState.mode === "show_ticket" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex items-start gap-2.5">
              <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isEn
                    ? `Fee Claim Ticket Template & Bulk Order ID Pack (${platform === "shopee" ? "Shopee" : "TikTok Shop"})`
                    : `Mẫu Ticket Khiếu Nại Phí & Gom Mã Đơn Hàng Loạt (${platform === "shopee" ? "Shopee" : "TikTok Shop"})`}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn ? (
                    <>
                      Bundled <strong>{claimOrders.length}</strong> claimable orders (est.{" "}
                      <strong className="text-rose-600">
                        {formatVnd(ticket.totalClaimAmount, locale)}
                      </strong>
                      ). Submit within <strong>{claimWindowDays} days</strong> of settlement before the platform claim portal closes!
                    </>
                  ) : (
                    <>
                      Gom sẵn <strong>{claimOrders.length}</strong> đơn cần khiếu nại (ước tính{" "}
                      <strong className="text-rose-600">
                        {formatVnd(ticket.totalClaimAmount, locale)}
                      </strong>
                      ). Nên gửi sớm trong vòng <strong>{claimWindowDays} ngày</strong> kể từ ngày quyết toán để tránh sàn đóng cổng khiếu nại!
                    </>
                  )}
                </p>
                {hasTicketTracking && (
                  <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={onlyOpenTickets}
                      onChange={(e) => setOnlyOpenTickets(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
                    />
                    <span>
                      {isEn
                        ? 'Only bundle "Not Submitted" orders (avoid duplicate claims)'
                        : 'Chỉ gom đơn "Chưa gửi Ticket" (tránh gửi trùng đơn đã đòi)'}
                    </span>
                  </label>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyToClipboard(
                    buildBulkOrderIdListText(claimOrders, platform, locale),
                    setCopiedIds
                  )
                }
                disabled={claimOrders.length === 0}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copiedIds ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    {isEn
                      ? `Copied ${claimOrders.length} Order IDs!`
                      : `Đã Copy ${claimOrders.length} mã đơn!`}
                  </>
                ) : (
                  <>
                    <ListChecks className="h-4 w-4 text-slate-600" />
                    {isEn
                      ? `Copy All Order IDs (${claimOrders.length})`
                      : `Copy toàn bộ mã đơn (${claimOrders.length})`}
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={claimOrders.length === 0 || exportingClaim}
                onClick={() => {
                  setExportingClaim(true);
                  void exportBulkClaimExcel(
                    claimOrders,
                    platform,
                    ticketStatusByOrderId,
                    claimWindowDays,
                    locale
                  ).finally(() => setExportingClaim(false));
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                {exportingClaim
                  ? isEn
                    ? "Exporting..."
                    : "Đang xuất..."
                  : isEn
                    ? "Download Claim Excel (.xlsx)"
                    : "Tải Excel khiếu nại (.xlsx)"}
              </button>

              <button
                type="button"
                onClick={() =>
                  void copyToClipboard(
                    `${ticket.title}\n\n${ticket.body}`,
                    setCopied
                  )
                }
                disabled={ticket.orderCount === 0}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-400" />
                    {isEn ? "Copied Ticket Text!" : "Đã Copy nội dung Ticket!"}
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    {isEn ? "Copy Claim Ticket (1-Tap)" : "Copy mẫu Ticket (1 chạm)"}
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-2 break-words text-xs font-bold text-slate-900">
              {isEn ? "Subject:" : "Tiêu đề:"} {ticket.title}
            </div>
            <pre className="max-h-60 overflow-x-auto overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-700">
              {ticket.body}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
