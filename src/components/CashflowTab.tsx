"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  ReferenceLine,
  Legend,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
} from "recharts";
import {
  AlertOctagon,
  ArrowRight,
  TrendingDown,
  TrendingUp,
  Wallet,
  Receipt,
  SlidersHorizontal,
  CheckCircle2,
  Clock,
  FilePlus2,
  Download,
  X,
  Scale,
  CalendarDays,
  Copy,
  Check,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import { formatDecimalVi, formatPercentVi } from "@/lib/reconcile/formatters";
import { buildZaloSummaryText } from "@/lib/reconcile/report-summary";
import { SPREADSHEET_FILE_ACCEPT } from "@/lib/files/mobile-file-io";
import {
  getActiveTheme,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from "@/lib/theme/theme-manager";
import { PaginationBar } from "@/components/PaginationBar";
import { HelpTooltip } from "@/components/HelpTooltip";
import type {
  DailyTrendPoint,
  DateFilterField,
  ReconciledOrder,
  ReconciliationSummary,
  SkuSummary,
  UnsettledCrossCheckResult,
} from "@/lib/reconcile/types";

interface CashflowTabProps {
  summary: ReconciliationSummary;
  reportTitle?: string;
  periodLabel?: string;
  skuSummaries?: SkuSummary[];
  dailyTrends?: DailyTrendPoint[];
  adjustmentOrders?: ReconciledOrder[];
  dateField?: DateFilterField;
  isDateFiltered?: boolean;
  unsettledResult?: UnsettledCrossCheckResult | null;
  orderReportError?: string | null;
  onDismissOrderReportError?: () => void;
  onAttachOrderReport?: (file: File | null) => void;
  onSelectOrder?: (order: ReconciledOrder) => void;
  adSpend: number;
  onChangeAdSpend: (val: number) => void;
  adSpendDisabled?: boolean;
  adSpendLockedReason?: string | null;
  highFeeThresholdPct: number;
  onChangeHighFeeThresholdPct: (val: number) => void;
  onJumpToFlags: () => void;
  onJumpToSkus: () => void;
}

export function CashflowTab({
  summary,
  reportTitle,
  periodLabel,
  skuSummaries = [],
  dailyTrends = [],
  adjustmentOrders = [],
  dateField = "settlementDate",
  isDateFiltered = false,
  unsettledResult,
  orderReportError,
  onDismissOrderReportError,
  onAttachOrderReport,
  onSelectOrder,
  adSpend,
  onChangeAdSpend,
  adSpendDisabled = false,
  adSpendLockedReason = null,
  highFeeThresholdPct,
  onChangeHighFeeThresholdPct,
  onJumpToFlags,
  onJumpToSkus,
}: CashflowTabProps) {
  const orderInputRef = useRef<HTMLInputElement | null>(null);
  const generatorModRef = useRef<
    typeof import("@/lib/samples/generator") | null
  >(null);
  const [adjPage, setAdjPage] = useState(1);
  const [isDark, setIsDark] = useState(false);
  const [copiedZalo, setCopiedZalo] = useState(false);

  const handleCopyZaloSummary = async () => {
    const text = buildZaloSummaryText({
      title:
        reportTitle?.trim() ||
        (summary.platform === "shopee" ? "Shopee VN" : "TikTok Shop VN"),
      platform: summary.platform,
      periodLabel,
      summary,
      skuSummaries,
      unsettledResult,
    });

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("fallback");
      }
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
      } finally {
        document.body.removeChild(textarea);
      }
    }

    setCopiedZalo(true);
    window.setTimeout(() => setCopiedZalo(false), 2600);
  };

  useEffect(() => {
    setIsDark(getActiveTheme() === "dark");
    const onThemeChange = (e: Event) => {
      const custom = e as CustomEvent<ThemeMode>;
      if (custom.detail === "dark" || custom.detail === "light") {
        setIsDark(custom.detail === "dark");
      } else {
        setIsDark(getActiveTheme() === "dark");
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        setIsDark(e.newValue === "dark");
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void import("@/lib/samples/generator").then((m) => {
      if (active) generatorModRef.current = m;
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadOrderSample = () => {
    if (generatorModRef.current) {
      generatorModRef.current.downloadSampleOrderReportExcel(summary.platform);
      return;
    }
    void import("@/lib/samples/generator").then((m) => {
      generatorModRef.current = m;
      m.downloadSampleOrderReportExcel(summary.platform);
    });
  };

  useEffect(() => {
    setAdjPage(1);
  }, [adjustmentOrders]);

  const ADJ_PAGE_SIZE = 15;
  const pagedAdjustments = useMemo(() => {
    const start = (adjPage - 1) * ADJ_PAGE_SIZE;
    return adjustmentOrders.slice(start, start + ADJ_PAGE_SIZE);
  }, [adjustmentOrders, adjPage]);

  const payoutPct =
    summary.totalGmv > 0
      ? formatDecimalVi((summary.totalNetPayout / summary.totalGmv) * 100, 1)
      : "0,0";
  const feeTotalWithAff = summary.totalPlatformFees + summary.totalAffiliateFee;
  const feePct =
    summary.totalGmv > 0
      ? formatDecimalVi((feeTotalWithAff / summary.totalGmv) * 100, 1)
      : "0,0";

  const chartGridStroke = isDark ? "#263348" : "#e2e8f0";
  const chartTickFill = isDark ? "#94a3b8" : "#64748b";
  const chartCategoryFill = isDark ? "#cbd5e1" : "#334155";
  const chartTooltipStyle: React.CSSProperties = isDark
    ? {
        borderRadius: "10px",
        border: "1px solid #334155",
        backgroundColor: "#0f172a",
        color: "#f8fafc",
        fontSize: "12px",
      }
    : {
        borderRadius: "10px",
        border: "1px solid #e2e8f0",
        backgroundColor: "#ffffff",
        color: "#0f172a",
        fontSize: "12px",
      };
  const chartItemStyle: React.CSSProperties = {
    color: isDark ? "#f1f5f9" : "#0f172a",
  };

  const chartData = [
    {
      name: "Doanh thu (GMV)",
      value: summary.totalGmv,
      color: isDark ? "#e2e8f0" : "#0f172a",
    },
    { name: "Voucher Shop", value: summary.totalSellerVoucher, color: "#f59e0b" },
    { name: "Phí sàn (4 loại)", value: summary.totalPlatformFees, color: "#ea580c" },
    { name: "Hoa hồng Aff", value: summary.totalAffiliateFee, color: "#e11d48" },
    { name: "Lệch ship", value: summary.totalShippingLoss, color: "#be123c" },
    { name: "Thuế trừ hộ", value: summary.totalTaxWithheld, color: "#6366f1" },
    { name: "Thực nhận ví", value: summary.totalNetPayout, color: "#0284c7" },
    { name: "Giá vốn (COGS)", value: summary.totalCogs, color: "#64748b" },
    {
      name: "Lãi ròng thật",
      value: summary.totalNetProfit,
      color: summary.totalNetProfit >= 0 ? "#059669" : "#dc2626",
    },
  ];

  const feeBreakdown = [
    { label: "Phí cố định / Hoa hồng sàn", value: summary.totalPlatformFeeFixed },
    { label: "Phí thanh toán", value: summary.totalPlatformFeePayment },
    {
      label: "Phí dịch vụ (Freeship / Voucher Xtra / SFP)",
      value: summary.totalPlatformFeeService,
    },
    {
      label: "Phí hạ tầng / Xử lý đơn hàng",
      value: summary.totalPlatformFeeInfra,
    },
    {
      label: "Hoa hồng Affiliate (Tiếp thị liên kết)",
      value: summary.totalAffiliateFee,
    },
    {
      label: "Chênh lệch cước vận chuyển Shop chịu",
      value: summary.totalShippingLoss,
    },
    ...(summary.totalSellerCoinCashback > 0
      ? [
          {
            label: "Hoàn xu người bán tài trợ [11]",
            value: summary.totalSellerCoinCashback,
          },
        ]
      : []),
    ...(summary.totalReturnFee > 0
      ? [
          {
            label: "Phí hoàn hàng tách riêng [12]",
            value: summary.totalReturnFee,
          },
        ]
      : []),
    {
      label: "Thuế GTGT + TNCN sàn khấu trừ hộ",
      value: summary.totalTaxWithheld,
    },
  ];

  const losingDaysCount = dailyTrends.filter((d) => d.netProfit < 0).length;
  const trendChartData = dailyTrends.map((d) => ({
    ...d,
    shortDate:
      d.date.length >= 10
        ? `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`
        : d.date,
  }));

  return (
    <div className="space-y-5">
      {/* Quick Share Bar: One-click Zalo/Telegram Summary Copy */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500">
          Tổng quan dòng tiền, phí sàn &amp; lợi nhuận ròng kỳ này
        </span>
        <button
          type="button"
          onClick={() => void handleCopyZaloSummary()}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold shadow-2xs transition ${
            copiedZalo
              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
          }`}
        >
          {copiedZalo ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span>Đã Copy tóm tắt Zalo!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-slate-500" />
              <span>Copy tóm tắt gửi Zalo</span>
            </>
          )}
        </button>
      </div>

      {/* 1. Top 4 Primary KPI Cards (Hero metrics first, zero duplication!) */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4.5 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <span>Doanh thu thành công (GMV)</span>
            <Receipt className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatVnd(summary.totalGmv)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {summary.completedOrders} thành công •{" "}
            <span
              className={
                summary.returnedOrders > 0
                  ? "font-semibold text-rose-600"
                  : "text-slate-500"
              }
            >
              {summary.returnedOrders} đơn hoàn
            </span>
            {summary.returnedGmv > 0 && (
              <span className="mt-0.5 block text-[11px] text-slate-400 tabular-nums">
                (Chưa tính {formatVnd(summary.returnedGmv)} đơn hoàn/hủy)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4.5 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <span>Thực nhận về ví</span>
            <Wallet className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatVnd(summary.totalNetPayout)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Còn <strong className="text-slate-700">{payoutPct}%</strong> GMV •
            Phí + Aff <strong className="text-slate-700">{feePct}%</strong>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4.5 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <span>Lợi nhuận ròng thực tế</span>
            {summary.totalNetProfit >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingDown className="h-4 w-4 text-rose-600" />
            )}
          </div>
          <div
            className={`mt-2 text-2xl font-extrabold tabular-nums ${
              summary.totalNetProfit >= 0 ? "text-emerald-600" : "text-rose-600"
            }`}
          >
            {formatVnd(summary.totalNetProfit)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Biên ròng:{" "}
            <strong className="text-slate-700">
              {formatPercentVi(summary.netMargin, 1)}
            </strong>{" "}
            •{" "}
            {summary.missingCogsSkuCount > 0 ? (
              <button
                type="button"
                onClick={onJumpToSkus}
                className="font-semibold text-amber-700 underline decoration-amber-400 underline-offset-2 hover:text-amber-900"
              >
                {summary.missingCogsSkuCount} SKU thiếu giá vốn
              </button>
            ) : (
              <span className="text-emerald-700">Đã đủ giá vốn</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onJumpToFlags}
          className="group rounded-2xl border border-rose-200 bg-rose-50/70 p-4.5 text-left shadow-2xs transition hover:border-rose-400 hover:bg-rose-50"
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-rose-700">
            <span>Cảnh báo thất thoát / lỗ</span>
            <AlertOctagon className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-rose-700 tabular-nums">
            {formatVnd(summary.potentialLeakAmount)}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs font-semibold text-rose-600">
            <span>
              {summary.flaggedOrdersCount} đơn cờ đỏ ({summary.criticalFlagCount}{" "}
              nghiêm trọng)
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 transition group-hover:translate-x-0.5" />
          </div>
          {unsettledResult && unsettledResult.overdueHeldCount > 0 && (
            <div className="mt-1 text-[11px] font-medium text-rose-700 tabular-nums">
              + {unsettledResult.overdueHeldCount} đơn giam &gt;15d riêng (
              {formatVnd(unsettledResult.overdueHeldAmount)})
            </div>
          )}
        </button>
      </div>

      {/* 2. Compact Utility Strips: Unsettled (>15d) Cross-Check + Collapsible Ads/Threshold Controls */}
      <div className="space-y-2.5">
        {(onAttachOrderReport || unsettledResult) && (
          <div
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              unsettledResult && unsettledResult.overdueHeldCount > 0
                ? "border-rose-200 bg-rose-50/60"
                : "border-slate-200 bg-white"
            }`}
          >
            {onAttachOrderReport && (
              <input
                ref={orderInputRef}
                type="file"
                accept={SPREADSHEET_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (f) onAttachOrderReport(f);
                  e.target.value = "";
                }}
              />
            )}

            {unsettledResult ? (
              <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                    <Clock className="h-3.5 w-3.5 text-slate-500" />
                    Chờ quyết toán:
                    <strong className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {formatVnd(unsettledResult.totalUnsettledAmount)}
                    </strong>
                    <span className="font-medium text-slate-500">
                      ({unsettledResult.totalUnsettledCount} đơn chưa về ví • ≤15
                      ngày: {unsettledResult.pendingNormalCount} đơn)
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    <span className="max-w-36 truncate">
                      {unsettledResult.fileName}
                    </span>
                    {onAttachOrderReport && (
                      <button
                        type="button"
                        onClick={() => onAttachOrderReport(null)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        title="Gỡ file đơn hàng"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                </div>

                {unsettledResult.overdueHeldCount > 0 ? (
                  <button
                    type="button"
                    onClick={onJumpToFlags}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-rose-700"
                  >
                    <span>
                      Bắt {unsettledResult.overdueHeldCount} đơn giam &gt;15
                      ngày ({formatVnd(unsettledResult.overdueHeldAmount)})
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Không có đơn bị giam &gt;15 ngày
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2 text-slate-600">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <div>
                    <span>
                      <strong className="text-slate-800">
                        Soi tiền chờ quyết toán &amp; đơn bị giam &gt;15 ngày:
                      </strong>{" "}
                      kẹp thêm File Danh sách Đơn hàng từ Seller Center (Miễn phí).
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {summary.platform === "shopee"
                        ? "Shopee Seller Center → Quản lý đơn hàng → Tất cả → Xuất file Excel"
                        : "TikTok Shop Seller Center → Orders → Manage Orders → Export"}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadOrderSample}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    <Download className="h-3 w-3" />
                    File mẫu
                  </button>
                  <button
                    type="button"
                    onClick={() => orderInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Kẹp File Đơn hàng
                  </button>
                </div>
              </div>
            )}

            {orderReportError && (
              <div className="mt-2.5 flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
                <span>{orderReportError}</span>
                {onDismissOrderReportError && (
                  <button
                    type="button"
                    onClick={onDismissOrderReportError}
                    aria-label="Đóng cảnh báo File Đơn hàng"
                    className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Always-Visible Compact Controls Bar (Ad Spend & Fee Threshold) */}
        <div className="grid gap-3.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs sm:grid-cols-2 sm:items-center">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-1.5">
              <label
                htmlFor="cashflow-ad-spend"
                className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>Chi phí quảng cáo (Ads) kỳ này (VNĐ):</span>
              </label>
              <HelpTooltip
                ariaLabel="Giải thích Chi phí quảng cáo (Ads) kỳ này"
                title="Chi phí quảng cáo (Ads) kỳ này"
                description="File quyết toán của sàn chưa có tiền nạp chạy Shopee/TikTok Ads. Nhập tổng tiền Ads đã tiêu trong kỳ để trừ thẳng vào Lợi nhuận ròng thực tế, giúp bạn biết lãi bỏ túi thật sự."
              />
            </div>
            <input
              id="cashflow-ad-spend"
              type="number"
              inputMode="numeric"
              min={0}
              step={50000}
              disabled={adSpendDisabled}
              value={adSpend}
              onChange={(e) => {
                if (adSpendDisabled) return;
                onChangeAdSpend(Math.max(0, Number(e.target.value) || 0));
              }}
              className="w-36 max-w-full shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-right text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
          <div className="flex items-center justify-between gap-3 sm:border-l sm:border-slate-100 sm:pl-4">
            <div className="flex min-w-0 items-center gap-1.5">
              <label
                htmlFor="cashflow-fee-threshold"
                className="font-semibold text-slate-700"
              >
                Ngưỡng gắn cờ Phí sàn + Aff cao (%):
              </label>
              <HelpTooltip
                ariaLabel="Giải thích Ngưỡng gắn cờ Phí sàn + Affiliate cao"
                title="Ngưỡng gắn cờ Phí sàn + Affiliate cao"
                description="Mức trần báo động cho tỷ lệ (4 loại phí sàn + hoa hồng Affiliate) / Doanh thu đơn. Đơn nào vượt mức này sẽ bị gắn Cờ Đỏ ở Tab 3 để bạn soi lại — không làm thay đổi số tiền thực nhận."
                tip="Gợi ý: ngành biên lãi mỏng để 18–22%, ngành có booking KOC/biên dày để 30–35%."
              />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <input
                id="cashflow-fee-threshold"
                type="range"
                min={5}
                max={60}
                step={1}
                value={highFeeThresholdPct}
                onChange={(e) =>
                  onChangeHighFeeThresholdPct(Number(e.target.value))
                }
                className="w-36 accent-slate-900"
              />
              <span className="w-10 text-right text-xs font-extrabold text-slate-900 tabular-nums">
                {highFeeThresholdPct}%
              </span>
            </div>
          </div>
          {adSpendLockedReason && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900 sm:col-span-2">
              {adSpendLockedReason}
            </div>
          )}
          {isDateFiltered && adSpend > 0 && !adSpendDisabled && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900 sm:col-span-2">
              Lưu ý: Đang trừ toàn bộ chi phí Ads cả kỳ ({formatVnd(adSpend)}) vào khoảng ngày đang lọc — bạn có thể điều chỉnh lại số Ads cho khớp khoảng ngày này.
            </div>
          )}
        </div>
      </div>

      {/* 3. Daily Trend Dual-Line Chart */}
      {trendChartData.length >= 2 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-slate-500" />
                <h3 className="text-sm font-bold text-slate-900">
                  Xu hướng theo ngày (
                  {dateField === "orderDate"
                    ? "Ngày đặt đơn"
                    : "Ngày quyết toán"}
                  )
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                So sánh Doanh thu GMV, Thực nhận về ví và Lãi ròng sau giá vốn
                để bắt ngay ngày chạy Sale bị âm tiền.
              </p>
            </div>
            {losingDaysCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
                <TrendingDown className="h-3.5 w-3.5" />
                {losingDaysCount} ngày âm lợi nhuận
              </span>
            )}
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trendChartData}
                margin={{ top: 12, right: 20, left: 8, bottom: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                <XAxis
                  dataKey="shortDate"
                  dy={4}
                  tick={{ fontSize: 11, fill: chartTickFill }}
                />
                <YAxis
                  tickFormatter={(v) =>
                    `${formatDecimalVi(Number(v) / 1000000, 1)}tr`
                  }
                  tick={{ fontSize: 11, fill: chartTickFill }}
                  width={54}
                />
                <ReferenceLine
                  y={0}
                  stroke={isDark ? "#f87171" : "#dc2626"}
                  strokeDasharray="4 4"
                  label={{
                    value: "Hòa vốn (0₫)",
                    position: "insideBottomRight",
                    fill: isDark ? "#f87171" : "#dc2626",
                    fontSize: 10,
                    dy: -6,
                  }}
                />
                <Tooltip
                  formatter={(value: number | string, name: string) => [
                    formatVnd(Number(value)),
                    name,
                  ]}
                  labelFormatter={(label, payload) => {
                    const p = payload?.[0]?.payload as
                      | (DailyTrendPoint & { shortDate: string })
                      | undefined;
                    return p
                      ? `Ngày ${p.date} (${p.orderCount} đơn)`
                      : `Ngày ${label}`;
                  }}
                  contentStyle={chartTooltipStyle}
                  itemStyle={chartItemStyle}
                />
                <Legend
                  wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }}
                />
                <Line
                  type="monotone"
                  dataKey="gmv"
                  name="Doanh thu (GMV)"
                  stroke={isDark ? "#94a3b8" : "#64748b"}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="netPayout"
                  name="Thực nhận về ví"
                  stroke="#0284c7"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="netProfit"
                  name="Lãi ròng (trước Ads)"
                  stroke="#059669"
                  strokeWidth={3}
                  dot={{ r: 3.5 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* 4. Main Chart + Fee Breakdown Table */}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-3">
          <h3 className="mb-1 text-sm font-bold text-slate-900">
            Dòng tiền từ Doanh thu (GMV) → Thực nhận → Lãi ròng
          </h3>
          <p className="mb-4 text-xs text-slate-500">
            Các khoản bị khấu trừ trực tiếp trên sàn trước khi tiền về ví chủ
            shop.
          </p>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 16, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke={chartGridStroke}
                />
                <XAxis
                  type="number"
                  tickFormatter={(v) =>
                    `${formatDecimalVi(Number(v) / 1000000, 1)}tr`
                  }
                  tick={{ fontSize: 11, fill: chartTickFill }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={118}
                  tick={{
                    fontSize: 11,
                    fill: chartCategoryFill,
                    fontWeight: 500,
                  }}
                />
                <Tooltip
                  cursor={{
                    fill: isDark
                      ? "rgba(148, 163, 184, 0.1)"
                      : "rgba(148, 163, 184, 0.14)",
                  }}
                  formatter={(value: number | string) => [
                    formatVnd(Number(value)),
                    "Số tiền",
                  ]}
                  contentStyle={chartTooltipStyle}
                  itemStyle={chartItemStyle}
                />
                <Bar
                  dataKey="value"
                  radius={[0, 6, 6, 0]}
                  barSize={22}
                  isAnimationActive={false}
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
          <h3 className="mb-1 text-sm font-bold text-slate-900">
            Chi tiết các khoản bị sàn khấu trừ
          </h3>
          <p className="mb-4 text-xs text-slate-500">
            Tỷ trọng từng loại phí trên tổng GMV ({formatVnd(summary.totalGmv)}
            ).
          </p>
          <div className="divide-y divide-slate-100">
            {feeBreakdown.map((row) => {
              const ratio =
                summary.totalGmv > 0
                  ? formatDecimalVi((row.value / summary.totalGmv) * 100, 1)
                  : "0,0";
              return (
                <div
                  key={row.label}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <span className="pr-2 text-slate-600">{row.label}</span>
                  <div className="text-right tabular-nums">
                    <div className="font-bold text-slate-900">
                      {formatVnd(row.value)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {ratio}% GMV
                    </div>
                  </div>
                </div>
              );
            })}

            {summary.totalPlatformSubsidy > 0 && (
              <div className="flex items-center justify-between py-2.5 text-xs">
                <span className="pr-2 font-semibold text-emerald-700">
                  Sàn trợ giá / Hoàn bù từ sàn [14]
                </span>
                <div className="text-right tabular-nums">
                  <div className="font-extrabold text-emerald-700">
                    +{formatVnd(summary.totalPlatformSubsidy)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Cộng thêm vào tiền về ví
                  </div>
                </div>
              </div>
            )}

            {summary.adjustmentCount > 0 && (
              <div className="flex items-center justify-between py-2.5 text-xs">
                <span className="pr-2 font-semibold text-slate-800">
                  Đền bù / Phạt ngoài đơn ({summary.adjustmentCount} khoản)
                </span>
                <div className="text-right tabular-nums">
                  <div
                    className={`font-extrabold ${
                      summary.adjustmentNetTotal >= 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {summary.adjustmentNetTotal >= 0 ? "+" : ""}
                    {formatVnd(summary.adjustmentNetTotal)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Cộng/trừ thẳng ví sàn
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Dedicated Adjustments / Compensation / Penalties Breakdown */}
      {summary.adjustmentCount > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Scale className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Khoản Điều chỉnh / Đền bù / Phạt ngoài đơn hàng (
                  {summary.adjustmentCount} giao dịch)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Đã tách riêng để không làm sai lệch số lượng bán &amp; giá vốn
                  SKU.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1">
                <span className="text-emerald-700">Đền bù: </span>
                <strong className="font-extrabold text-emerald-800">
                  +{formatVnd(summary.adjustmentCompensationTotal)}
                </strong>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1">
                <span className="text-rose-700">Phạt/Truy thu: </span>
                <strong className="font-extrabold text-rose-800">
                  -{formatVnd(summary.adjustmentDeductionTotal)}
                </strong>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                <span className="text-slate-600">Ròng: </span>
                <strong
                  className={`font-extrabold ${
                    summary.adjustmentNetTotal >= 0
                      ? "text-emerald-700"
                      : "text-rose-700"
                  }`}
                >
                  {summary.adjustmentNetTotal >= 0 ? "+" : ""}
                  {formatVnd(summary.adjustmentNetTotal)}
                </strong>
              </div>
            </div>
          </div>

          {adjustmentOrders.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2.5">Mã điều chỉnh</th>
                    <th className="px-3.5 py-2.5">Ngày quyết toán</th>
                    <th className="px-3.5 py-2.5">Loại / Diễn giải</th>
                    <th className="px-3.5 py-2.5">SKU liên quan</th>
                    <th className="px-3.5 py-2.5 text-right">
                      Số tiền cộng / trừ ví
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedAdjustments.map((adj, idx) => (
                    <tr
                      key={`${adj.orderId}::${adj.skuCode}::${(adjPage - 1) * ADJ_PAGE_SIZE + idx}`}
                      onClick={() => onSelectOrder?.(adj)}
                      className={
                        onSelectOrder
                          ? "cursor-pointer hover:bg-slate-50"
                          : ""
                      }
                    >
                      <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900">
                        {adj.orderId}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-500">
                        {adj.settlementDate || adj.orderDate || "N/A"}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-semibold text-slate-800">
                          {adj.rawStatus}
                        </span>
                        {adj.productName &&
                          adj.productName !== adj.skuCode && (
                            <span className="ml-1.5 text-slate-500">
                              — {adj.productName}
                            </span>
                          )}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-600">
                        {adj.skuCode}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-extrabold tabular-nums ${
                          adj.netPayout >= 0
                            ? "text-emerald-700"
                            : "text-rose-600"
                        }`}
                      >
                        {adj.netPayout >= 0 ? "+" : ""}
                        {formatVnd(adj.netPayout)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <PaginationBar
                currentPage={adjPage}
                totalItems={adjustmentOrders.length}
                pageSize={ADJ_PAGE_SIZE}
                itemUnit="khoản điều chỉnh"
                onPageChange={setAdjPage}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
