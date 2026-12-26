"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Copy,
  Check,
  AlertTriangle,
  ShieldAlert,
  Receipt,
  Package,
  Calendar,
  Wallet,
  TrendingUp,
  TrendingDown,
  FileWarning,
  Clock,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import {
  DEFAULT_CLAIM_WINDOW_DAYS,
  evaluateClaimDeadline,
} from "@/lib/reconcile/claim-deadline";
import {
  formatDecimal,
  formatIsoDateLocalized,
  formatPercent,
} from "@/lib/i18n";
import { generateClaimTicket } from "@/lib/reconcile/ticket-templates";
import { useLocale } from "@/components/LocaleProvider";
import type { TicketStatus } from "@/lib/db/types";
import type { Platform, ReconciledOrder } from "@/lib/reconcile/types";

interface OrderDetailDrawerProps {
  order: ReconciledOrder | null;
  platform: Platform;
  ticketStatus?: TicketStatus;
  claimWindowDays?: number;
  onClose: () => void;
}

export function OrderDetailDrawer({
  order,
  platform,
  ticketStatus = "open",
  claimWindowDays = DEFAULT_CLAIM_WINDOW_DAYS,
  onClose,
}: OrderDetailDrawerProps) {
  const { locale, isEn, t } = useLocale();
  const [copiedId, setCopiedId] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const platformLabel = platform === "shopee" ? "Shopee VN" : "TikTok Shop VN";

  const statusMeta =
    order.orderStatus === "completed"
      ? {
          label: order.rawStatus || (isEn ? "Completed" : "Hoàn thành"),
          cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
        }
      : order.orderStatus === "returned"
        ? {
            label: order.rawStatus || (isEn ? "Returned / Refunded" : "Trả hàng / Hoàn tiền"),
            cls: "bg-rose-100 text-rose-800 border-rose-200",
          }
        : order.orderStatus === "adjustment"
          ? {
              label: order.rawStatus || (isEn ? "Adjustment / Compensation" : "Khoản điều chỉnh / Đền bù"),
              cls: "bg-indigo-100 text-indigo-800 border-indigo-200",
            }
          : {
              label: order.rawStatus || (isEn ? "Cancelled" : "Đã hủy"),
              cls: "bg-slate-100 text-slate-700 border-slate-200",
            };

  const singleTicket = order.hasActionableFlag
    ? generateClaimTicket(platform, [order], undefined, locale)
    : null;

  const claimDeadline = evaluateClaimDeadline({
    settlementDate: order.settlementDate,
    completedDate: order.completedDate,
    orderDate: order.orderDate,
    flags: order.flags,
    ticketStatus,
    windowDays: claimWindowDays,
    locale,
  });

  const copyText = async (text: string, kind: "id" | "ticket") => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    if (kind === "id") {
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } else {
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2500);
    }
  };

  const payoutRatioPct =
    order.orderStatus === "completed" && order.gmv > 0
      ? formatDecimal((order.netPayout / order.gmv) * 100, 1, locale)
      : null;
  const feeRatioPct =
    order.orderStatus === "completed" && order.gmv > 0
      ? formatDecimal(order.feeRatio * 100, 1, locale)
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${isEn ? "Order details" : "Chi tiết đơn hàng"} ${order.orderId}`}
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-bold text-white ${
                  platform === "shopee" ? "bg-orange-600" : "bg-slate-900"
                }`}
              >
                {platformLabel}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusMeta.cls}`}
              >
                {statusMeta.label}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <h3 className="font-mono text-base font-extrabold text-slate-900">
                {order.orderId}
              </h3>
              <button
                type="button"
                onClick={() => void copyText(order.orderId, "id")}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
              >
                {copiedId ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    {t.common.copied}
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    {isEn ? "Copy ID" : "Copy mã"}
                  </>
                )}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label={t.drawer.closeAria}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Dates & SKU Info */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <Package className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-slate-900">{order.productName}</div>
                <div className="mt-0.5 text-slate-500">
                  SKU:{" "}
                  <strong className="font-mono text-slate-700">
                    {order.skuCode}
                  </strong>{" "}
                  • {t.drawer.quantity}:{" "}
                  <strong className="text-slate-800">{order.quantity}</strong>
                </div>
              </div>
            </div>
            <div
              className={`grid gap-2 border-t border-slate-200 pt-2.5 text-[11px] ${
                order.completedDate ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"
              }`}
            >
              <div className="flex items-center gap-1.5 text-slate-600">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>
                  {isEn ? "Ordered:" : "Ngày đặt:"}{" "}
                  <strong className="text-slate-900">
                    {order.orderDate || "N/A"}
                  </strong>
                </span>
              </div>
              {order.completedDate && (
                <div className="flex items-center gap-1.5 text-slate-600">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                  <span>
                    {isEn ? "Completed:" : "Hoàn thành:"}{" "}
                    <strong className="text-slate-900">
                      {order.completedDate}
                    </strong>
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-slate-600">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>
                  {isEn ? "Settled:" : "Quyết toán:"}{" "}
                  <strong className="text-slate-900">
                    {order.settlementDate || "N/A"}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Red Flags Alert Box */}
          {order.flags.length > 0 && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wide text-rose-800">
                {isEn
                  ? `Reconciliation alerts on this order (${order.flags.length})`
                  : `Cảnh báo đối soát trên đơn này (${order.flags.length})`}
              </div>
              {order.flags.map((flag) => (
                <div
                  key={flag.code}
                  className="rounded-lg border border-rose-200/80 bg-white p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-bold text-rose-800">
                      {flag.severity === "critical" ? (
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      )}
                      {flag.title}
                    </span>
                    {flag.estimatedLoss > 0 && (
                      <span className="font-extrabold text-rose-700 tabular-nums">
                        {isEn ? "Gap" : "Lệch"} {formatVnd(flag.estimatedLoss, locale)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">{flag.detail}</p>
                </div>
              ))}
            </div>
          )}

          {/* Claim Deadline Callout */}
          {claimDeadline && (
            <div
              className={`rounded-xl border p-3.5 ${
                claimDeadline.tier === "urgent"
                  ? "border-rose-300 bg-rose-50/70"
                  : claimDeadline.tier === "soon"
                    ? "border-amber-300 bg-amber-50/70"
                    : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide ${
                    claimDeadline.tier === "urgent"
                      ? "text-rose-800"
                      : claimDeadline.tier === "soon"
                        ? "text-amber-800"
                        : "text-slate-700"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  {isEn
                    ? `Claim Deadline (${claimDeadline.windowDays}-day window)`
                    : `Đua hạn khiếu nại (${claimDeadline.windowDays} ngày)`}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    claimDeadline.tier === "urgent"
                      ? "bg-rose-600 text-white"
                      : claimDeadline.tier === "soon"
                        ? "bg-amber-100 text-amber-900 border border-amber-300"
                        : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {claimDeadline.shortLabel}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700">
                {isEn ? (
                  <>
                    Anchor: <strong>{claimDeadline.anchorLabel}</strong> (
                    {formatIsoDateLocalized(claimDeadline.anchorDate, locale)}) •
                    Est. deadline:{" "}
                    <strong className="text-slate-900">
                      {formatIsoDateLocalized(claimDeadline.deadlineDate, locale)}
                    </strong>
                    .{" "}
                    {claimDeadline.tier === "expired"
                      ? "Past reference window, though you can still open a ticket if category policy permits."
                      : "Copy the claim ticket below and submit before the dispute portal closes."}
                  </>
                ) : (
                  <>
                    Mốc tính: <strong>{claimDeadline.anchorLabel}</strong> (
                    {formatIsoDateLocalized(claimDeadline.anchorDate, locale)}) •
                    Hạn dự kiến:{" "}
                    <strong className="text-slate-900">
                      {formatIsoDateLocalized(claimDeadline.deadlineDate, locale)}
                    </strong>
                    .{" "}
                    {claimDeadline.tier === "expired"
                      ? "Đã quá mốc tham chiếu nhưng bạn vẫn có thể mở Ticket kiểm tra với sàn nếu chính sách ngành hàng cho phép."
                      : "Nên copy mẫu Ticket bên dưới gửi sớm trước khi sàn đóng cổng khiếu nại."}
                  </>
                )}
              </p>
            </div>
          )}

          {/* Seller-Center Vertical Financial Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 font-bold text-slate-900">
              <Receipt className="h-4 w-4 text-slate-600" />
              <span>
                {isEn
                  ? "Revenue & Deductions Breakdown (Seller Center Format)"
                  : "Bóc tách Chi tiết Doanh thu & Khấu trừ (Chuẩn Seller Center)"}
              </span>
            </div>

            <div className="divide-y divide-slate-100 px-4">
              {/* 1. GMV */}
              <div className="flex items-start justify-between gap-3 py-2.5">
                <span className="min-w-0 font-semibold text-slate-800">
                  {isEn
                    ? "1. Product Value / Gross Revenue (GMV)"
                    : "1. Giá trị sản phẩm / Doanh thu gộp (GMV)"}
                </span>
                <span className="shrink-0 font-bold text-slate-900 tabular-nums">
                  {formatVnd(order.gmv, locale)}
                </span>
              </div>

              {/* 2. Seller Voucher */}
              <div className="flex items-start justify-between gap-3 py-2.5">
                <span className="min-w-0 text-slate-600">
                  {isEn
                    ? "2. Seller Voucher / Shop Discount"
                    : "2. Mã giảm giá / Trợ giá của Shop"}
                </span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    order.sellerVoucher > 0 ? "text-amber-700" : "text-slate-400"
                  }`}
                >
                  {order.sellerVoucher > 0
                    ? `-${formatVnd(order.sellerVoucher, locale)}`
                    : "0₫"}
                </span>
              </div>

              {order.platformSubsidy > 0 && (
                <div className="flex items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0 text-slate-600">
                    {isEn
                      ? "• Platform Subsidy / Rebate [14]"
                      : "• Sàn trợ giá / Hoàn bù từ sàn [14]"}
                  </span>
                  <span className="shrink-0 font-semibold text-emerald-700 tabular-nums">
                    +{formatVnd(order.platformSubsidy, locale)}
                  </span>
                </div>
              )}

              {order.sellerCoinCashback > 0 && (
                <div className="flex items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0 text-slate-600">
                    {isEn
                      ? "• Seller Coin Cashback [11]"
                      : "• Hoàn xu người bán [11]"}
                  </span>
                  <span className="shrink-0 font-semibold text-amber-700 tabular-nums">
                    -{formatVnd(order.sellerCoinCashback, locale)}
                  </span>
                </div>
              )}

              {order.returnFee > 0 && (
                <div className="flex items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0 text-slate-600">
                    {isEn ? "• Return Fee [12]" : "• Phí hoàn hàng [12]"}
                  </span>
                  <span className="shrink-0 font-semibold text-rose-700 tabular-nums">
                    -{formatVnd(order.returnFee, locale)}
                  </span>
                </div>
              )}

              {/* 3. Platform Fees Group */}
              <div className="py-2.5 space-y-1.5">
                <div className="flex items-start justify-between gap-3 font-semibold text-slate-800">
                  <span className="min-w-0">
                    {isEn
                      ? `3. Total Marketplace Fees (${feeRatioPct ? `${feeRatioPct}% GMV incl. Aff` : "4 items"})`
                      : `3. Tổng Phí sàn thu (${feeRatioPct ? `${feeRatioPct}% GMV tính cả Aff` : "4 khoản"})`}
                  </span>
                  <span className="shrink-0 text-orange-700 tabular-nums">
                    {order.totalPlatformFees > 0
                      ? `-${formatVnd(order.totalPlatformFees, locale)}`
                      : formatVnd(-order.totalPlatformFees, locale)}
                  </span>
                </div>
                <div className="space-y-1 pl-3 border-l-2 border-slate-100 text-[11px] text-slate-500">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      {isEn
                        ? "• Fixed / Platform Commission Fee"
                        : "• Phí cố định / Hoa hồng nền tảng"}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {order.platformFeeFixed > 0
                        ? `-${formatVnd(order.platformFeeFixed, locale)}`
                        : formatVnd(-order.platformFeeFixed, locale)}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      {isEn
                        ? "• Payment / Transaction Fee"
                        : "• Phí thanh toán / Giao dịch"}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {order.platformFeePayment > 0
                        ? `-${formatVnd(order.platformFeePayment, locale)}`
                        : formatVnd(-order.platformFeePayment, locale)}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      {isEn
                        ? "• Service Fee (Freeship / Voucher Xtra / SFP)"
                        : "• Phí dịch vụ (Freeship / Voucher Xtra / SFP)"}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {order.platformFeeService > 0
                        ? `-${formatVnd(order.platformFeeService, locale)}`
                        : formatVnd(-order.platformFeeService, locale)}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      {isEn
                        ? "• Infrastructure / Order Processing Fee"
                        : "• Phí hạ tầng / Xử lý đơn hàng"}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {order.platformFeeInfra > 0
                        ? `-${formatVnd(order.platformFeeInfra, locale)}`
                        : formatVnd(-order.platformFeeInfra, locale)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 4. Affiliate */}
              <div className="flex items-start justify-between gap-3 py-2.5">
                <span className="min-w-0 text-slate-600">
                  {isEn
                    ? "4. Affiliate Marketing Commission"
                    : "4. Hoa hồng Tiếp thị liên kết (Affiliate)"}
                </span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    order.affiliateFee > 0 ? "text-rose-600" : "text-slate-400"
                  }`}
                >
                  {order.affiliateFee > 0
                    ? `-${formatVnd(order.affiliateFee, locale)}`
                    : "0₫"}
                </span>
              </div>

              {/* 5. Shipping Diff */}
              <div className="flex items-start justify-between gap-3 py-2.5">
                <span className="min-w-0 text-slate-600">
                  {isEn
                    ? "5. Shipping Fee Difference (Actual vs Estimated)"
                    : "5. Chênh lệch phí vận chuyển (Thực tế vs Ước tính)"}
                </span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    order.shippingDiff < 0
                      ? "text-rose-700 font-bold"
                      : order.shippingDiff > 0
                        ? "text-emerald-700"
                        : "text-slate-400"
                  }`}
                >
                  {formatVnd(order.shippingDiff, locale)}
                </span>
              </div>

              {/* 6. Tax Withheld */}
              <div className="flex items-start justify-between gap-3 py-2.5">
                <span className="min-w-0 text-slate-600">
                  {isEn
                    ? "6. Withheld VAT + PIT by Marketplace (typically 1.5% for goods)"
                    : "6. Thuế GTGT + TNCN sàn khấu trừ hộ (thường 1,5% với hàng hóa)"}
                </span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    order.taxWithheld > 0 ? "text-indigo-700" : "text-slate-400"
                  }`}
                >
                  {order.taxWithheld > 0
                    ? `-${formatVnd(order.taxWithheld, locale)}`
                    : "0₫"}
                </span>
              </div>
            </div>

            {/* Net Payout Subtotal */}
            <div className="flex items-center justify-between gap-3 border-t border-sky-200 bg-sky-50/80 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Wallet className="h-4 w-4 shrink-0 text-sky-700" />
                <div className="min-w-0">
                  <div className="font-extrabold text-sky-950">
                    {isEn
                      ? "= ACTUAL WALLET PAYOUT [18]"
                      : "= TIỀN SÀN TRẢ VỀ VÍ [18]"}
                  </div>
                  {payoutRatioPct && (
                    <div className="text-[11px] text-sky-700">
                      {isEn
                        ? `${payoutRatioPct}% of original GMV retained`
                        : `Còn lại ${payoutRatioPct}% so với GMV ban đầu`}
                    </div>
                  )}
                </div>
              </div>
              <span
                className={`shrink-0 text-base font-black tabular-nums ${
                  order.netPayout < 0 ? "text-rose-600" : "text-sky-800"
                }`}
              >
                {formatVnd(order.netPayout, locale)}
              </span>
            </div>

            {/* Expected vs Actual Payout Discrepancy Audit Bar */}
            {order.orderStatus !== "adjustment" && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[11px] ${
                  order.payoutDiscrepancy >= 1000
                    ? "border-rose-200 bg-rose-50/80 text-rose-900"
                    : order.payoutDiscrepancy <= -1000
                      ? "border-sky-200 bg-sky-50/60 text-sky-900"
                      : "border-emerald-200/70 bg-emerald-50/50 text-emerald-900"
                }`}
              >
                <div>
                  <span className="font-semibold">
                    {isEn
                      ? "Expected Net Payout Check [17]:"
                      : "Đối chiếu Tiền phải thu lý thuyết [17]:"}
                  </span>{" "}
                  <strong className="tabular-nums">
                    {formatVnd(order.expectedNetPayout, locale)}
                  </strong>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 font-extrabold tabular-nums ${
                    order.payoutDiscrepancy >= 1000
                      ? "bg-rose-200/80 text-rose-900"
                      : order.payoutDiscrepancy <= -1000
                        ? "bg-sky-200/80 text-sky-900"
                        : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {order.payoutDiscrepancy >= 1000
                    ? isEn
                      ? `Gap [19]: Short ${formatVnd(order.payoutDiscrepancy, locale)}`
                      : `Chênh lệch [19]: Thiếu ${formatVnd(order.payoutDiscrepancy, locale)}`
                    : order.payoutDiscrepancy <= -1000
                      ? isEn
                        ? `Gap [19]: Extra +${formatVnd(Math.abs(order.payoutDiscrepancy), locale)}`
                        : `Chênh lệch [19]: Sàn cộng thêm ${formatVnd(Math.abs(order.payoutDiscrepancy), locale)}`
                      : isEn
                        ? "Gap [19]: Exact match 0₫"
                        : "Chênh lệch [19]: Khớp chuẩn 0₫"}
                </span>
              </div>
            )}

            {/* COGS & Real Net Profit */}
            <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="font-semibold text-slate-700">
                  {isEn
                    ? "7. Less Cost of Goods Sold (COGS)"
                    : "7. Trừ Giá vốn hàng bán (COGS)"}
                </span>
                <div className="text-[11px] text-slate-500">
                  {order.orderStatus !== "completed"
                    ? isEn
                      ? "Returned / cancelled / adjustment rows incur 0₫ COGS"
                      : "Đơn hoàn / hủy / điều chỉnh không trừ tồn kho bán"
                    : order.cogsUnit !== null
                      ? `${formatVnd(order.cogsUnit, locale)} × ${order.quantity} ${isEn ? "units" : "SP"}`
                      : isEn
                        ? "SKU COGS not entered yet in Tab 2"
                        : "Chưa nhập giá vốn cho SKU này ở Tab 2"}
                </div>
              </div>
              <span className="shrink-0 font-bold text-slate-800 tabular-nums">
                {order.totalCogs > 0
                  ? `-${formatVnd(order.totalCogs, locale)}`
                  : "0₫"}
              </span>
            </div>

            <div
              className={`flex items-center justify-between border-t px-4 py-3.5 ${
                order.netProfit >= 0
                  ? "border-emerald-200 bg-emerald-50"
                  : "border-rose-200 bg-rose-50"
              }`}
            >
              <div className="flex items-center gap-2">
                {order.netProfit >= 0 ? (
                  <TrendingUp className="h-4 w-4 text-emerald-700" />
                ) : (
                  <TrendingDown className="h-4 w-4 text-rose-700" />
                )}
                <div>
                  <div
                    className={`font-extrabold ${
                      order.netProfit >= 0 ? "text-emerald-950" : "text-rose-950"
                    }`}
                  >
                    {isEn
                      ? "= REAL NET PROFIT / LOSS"
                      : "= LÃI / LỖ RÒNG THẬT BỎ TÚI"}
                  </div>
                  {order.orderStatus === "completed" && order.gmv > 0 && (
                    <div
                      className={`text-[11px] ${
                        order.netProfit >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {isEn ? "Order profit margin:" : "Biên lợi nhuận đơn:"}{" "}
                      {formatPercent(order.profitMargin, 1, locale)} GMV
                    </div>
                  )}
                </div>
              </div>
              <span
                className={`text-lg font-black tabular-nums ${
                  order.netProfit >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {formatVnd(order.netProfit, locale)}
              </span>
            </div>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          {singleTicket && singleTicket.orderCount > 0 ? (
            <button
              type="button"
              onClick={() =>
                void copyText(
                  `${singleTicket.title}\n\n${singleTicket.body}`,
                  "ticket"
                )
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700"
            >
              {copiedTicket ? (
                <>
                  <Check className="h-4 w-4" />
                  {t.drawer.copiedOrderTicket}
                </>
              ) : (
                <>
                  <FileWarning className="h-4 w-4" />
                  {t.drawer.copyOrderTicket}
                </>
              )}
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">
              {isEn ? (
                <>
                  Tip: Press <strong>ESC</strong> or click outside to close.
                </>
              ) : (
                <>
                  Mẹo: Bấm phím <strong>ESC</strong> hoặc vùng tối để đóng nhanh.
                </>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}
