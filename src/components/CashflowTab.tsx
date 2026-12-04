"use client";

import React, { useRef } from "react";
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
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import type {
  DailyTrendPoint,
  DateFilterField,
  ReconciledOrder,
  ReconciliationSummary,
  UnsettledCrossCheckResult,
} from "@/lib/reconcile/types";

interface CashflowTabProps {
  summary: ReconciliationSummary;
  dailyTrends?: DailyTrendPoint[];
  adjustmentOrders?: ReconciledOrder[];
  dateField?: DateFilterField;
  unsettledResult?: UnsettledCrossCheckResult | null;
  onAttachOrderReport?: (file: File | null) => void;
  onSelectOrder?: (order: ReconciledOrder) => void;
  adSpend: number;
  onChangeAdSpend: (val: number) => void;
  highFeeThresholdPct: number;
  onChangeHighFeeThresholdPct: (val: number) => void;
  onJumpToFlags: () => void;
  onJumpToSkus: () => void;
}

export function CashflowTab({
  summary,
  dailyTrends = [],
  adjustmentOrders = [],
  dateField = "settlementDate",
  unsettledResult,
  onAttachOrderReport,
  onSelectOrder,
  adSpend,
  onChangeAdSpend,
  highFeeThresholdPct,
  onChangeHighFeeThresholdPct,
  onJumpToFlags,
  onJumpToSkus,
}: CashflowTabProps) {
  const orderInputRef = useRef<HTMLInputElement | null>(null);

  const payoutPct =
    summary.totalGmv > 0
      ? ((summary.totalNetPayout / summary.totalGmv) * 100).toFixed(1)
      : "0.0";
  const feeTotalWithAff = summary.totalPlatformFees + summary.totalAffiliateFee;
  const feePct =
    summary.totalGmv > 0
      ? ((feeTotalWithAff / summary.totalGmv) * 100).toFixed(1)
      : "0.0";

  const chartData = [
    { name: "Doanh thu (GMV)", value: summary.totalGmv, color: "#0f172a" },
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
    {
      label: "Thuế GTGT + TNCN sàn khấu trừ hộ",
      value: summary.totalTaxWithheld,
    },
  ];

  const losingDaysCount = dailyTrends.filter((d) => d.netProfit < 0).length;
  const trendChartData = dailyTrends.map((d) => ({
    ...d,
    shortDate: d.date.length >= 10 ? `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}` : d.date,
  }));

  return (
    <div className="space-y-6">
      {/* Seller-Center 2-Card Settlement Status Strip (Settled vs Unsettled / Held >15d) */}
      {(onAttachOrderReport || unsettledResult) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Card A: Settled */}
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/70 via-white to-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                ĐÃ QUYẾT TOÁN VỀ VÍ (SETTLED)
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {summary.totalOrders} dòng giao dịch trong file
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-2xl font-black text-emerald-700 tabular-nums">
                {formatVnd(summary.totalNetPayout)}
              </div>
              <div className="text-xs text-slate-600">
                GMV gốc: <strong className="text-slate-900">{formatVnd(summary.totalGmv)}</strong>
              </div>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Tiền sàn đã chốt sổ kỳ {summary.periodStart || "N/A"} → {summary.periodEnd || "N/A"} (Giống mục &ldquo;Đã thanh toán&rdquo; trên Seller Center).
            </p>
          </div>

          {/* Card B: Unsettled & Overdue >15d Cross-Check */}
          <div
            className={`rounded-2xl border p-4 shadow-xs ${
              unsettledResult && unsettledResult.overdueHeldCount > 0
                ? "border-2 border-rose-300 bg-rose-50/50"
                : "border-indigo-200 bg-gradient-to-br from-indigo-50/60 via-white to-white"
            }`}
          >
            {onAttachOrderReport && (
              <input
                ref={orderInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (f) onAttachOrderReport(f);
                  e.target.value = "";
                }}
              />
            )}

            {unsettledResult ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-800">
                    <Clock className="h-3.5 w-3.5" />
                    CHỜ QUYẾT TOÁN (UNSETTLED)
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="max-w-40 truncate font-medium text-slate-500">
                      {unsettledResult.fileName}
                    </span>
                    {onAttachOrderReport && (
                      <button
                        type="button"
                        onClick={() => onAttachOrderReport(null)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                        title="Gỡ file đơn hàng"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="text-2xl font-black text-indigo-800 tabular-nums">
                      {formatVnd(unsettledResult.totalUnsettledAmount)}
                    </span>
                    <span className="ml-2 text-xs font-semibold text-slate-600">
                      ({unsettledResult.totalUnsettledCount} đơn chưa về ví)
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Chờ bình thường (≤15 ngày):{" "}
                    <strong>
                      {unsettledResult.pendingNormalCount} đơn ({formatVnd(unsettledResult.pendingNormalAmount)})
                    </strong>
                  </span>
                </div>

                {unsettledResult.overdueHeldCount > 0 ? (
                  <button
                    type="button"
                    onClick={onJumpToFlags}
                    className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl bg-rose-600 px-3.5 py-2 text-left text-xs font-bold text-white shadow-xs hover:bg-rose-700"
                  >
                    <span>
                      🚨 Bắt được {unsettledResult.overdueHeldCount} đơn giao xong &gt;15 ngày bị giam tiền ({formatVnd(unsettledResult.overdueHeldAmount)})!
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 underline">
                      Đòi giải ngân
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                ) : (
                  <p className="mt-2 text-[11px] font-semibold text-emerald-700">
                    ✓ Không có đơn nào giao xong quá 15 ngày bị treo giải ngân.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex h-full flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-800">
                      <Clock className="h-3.5 w-3.5" />
                      SOI TIỀN CHỜ QUYẾT TOÁN &amp; ĐƠN BỊ GIAM &gt;15 NGÀY
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                      MIỄN PHÍ
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    Kẹp thêm <strong>File Danh sách Đơn hàng</strong> xuất từ Seller Center để biết tổng tiền đang nằm trên sàn &amp; tự động phát hiện đơn giao thành công quá 15 ngày chưa được giải ngân.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => orderInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    + Đính kèm File Đơn hàng
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void import("@/lib/samples/generator").then((m) =>
                        m.downloadSampleOrderReportExcel(summary.platform)
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <Download className="h-3 w-3" />
                    Tải file Đơn hàng mẫu
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>DOANH THU GỘP (GMV)</span>
            <Receipt className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatVnd(summary.totalGmv)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {summary.completedOrders} đơn thành công •{" "}
            <span className="font-semibold text-rose-600">
              {summary.returnedOrders} đơn hoàn
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>THỰC NHẬN VỀ VÍ SÀN</span>
            <Wallet className="h-4 w-4 text-sky-500" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-sky-700 tabular-nums">
            {formatVnd(summary.totalNetPayout)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Còn lại <strong>{payoutPct}%</strong> GMV (Phí sàn + Aff chiếm{" "}
            <strong className="text-orange-600">{feePct}%</strong>)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>LỢI NHUẬN RÒNG THỰC TẾ</span>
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
            <strong>{(summary.netMargin * 100).toFixed(1)}%</strong> •{" "}
            {summary.missingCogsSkuCount > 0 ? (
              <button
                type="button"
                onClick={onJumpToSkus}
                className="font-semibold text-amber-600 underline hover:text-amber-700"
              >
                {summary.missingCogsSkuCount} SKU chưa có giá vốn
              </button>
            ) : (
              <span>Đã đủ giá vốn SKU</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onJumpToFlags}
          className="group rounded-2xl border-2 border-rose-200 bg-rose-50/70 p-5 text-left shadow-xs transition hover:border-rose-400 hover:bg-rose-50"
        >
          <div className="flex items-center justify-between text-xs font-bold text-rose-700">
            <span>CẢNH BÁO THẤT THOÁT / LỖ</span>
            <AlertOctagon className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-rose-700 tabular-nums">
            {formatVnd(
              summary.potentialLeakAmount +
                (unsettledResult?.overdueHeldAmount ?? 0)
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs font-semibold text-rose-600">
            <span>
              {summary.flaggedOrdersCount} đơn cờ đỏ
              {unsettledResult && unsettledResult.overdueHeldCount > 0
                ? ` + ${unsettledResult.overdueHeldCount} đơn giam >15d`
                : ` (${summary.criticalFlagCount} nghiêm trọng)`}
            </span>
            <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
          </div>
        </button>
      </div>

      {/* Controls Bar (Ad Spend & Fee Threshold) */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <SlidersHorizontal className="h-4 w-4 text-slate-400" />
            <span>Chi phí quảng cáo (Ads) kỳ này (VNĐ):</span>
          </div>
          <input
            type="number"
            min={0}
            step={50000}
            value={adSpend}
            onChange={(e) =>
              onChangeAdSpend(Math.max(0, Number(e.target.value) || 0))
            }
            className="w-40 rounded-lg border border-slate-300 px-3 py-1.5 text-right text-sm font-semibold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-xs font-semibold text-slate-700">
            Ngưỡng gắn cờ Phí sàn + Aff cao (%):
          </span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={15}
              max={45}
              step={1}
              value={highFeeThresholdPct}
              onChange={(e) =>
                onChangeHighFeeThresholdPct(Number(e.target.value))
              }
              className="w-28 accent-slate-900"
            />
            <span className="w-12 text-right text-sm font-bold text-slate-900 tabular-nums">
              {highFeeThresholdPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Daily Trend Dual-Line Chart (Feature #3: GMV vs Net Payout vs Real Net Profit by Day) */}
      {trendChartData.length >= 2 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Biểu đồ Xu hướng theo từng ngày (
                  {dateField === "orderDate"
                    ? "Theo Ngày đặt đơn — Soi ngày Sale"
                    : "Theo Ngày quyết toán"}
                  )
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                So sánh trực tiếp <strong>Doanh thu GMV</strong> với{" "}
                <strong>Thực nhận về ví</strong> và{" "}
                <strong>Lãi ròng sau giá vốn</strong> để phát hiện ngay những ngày Mega Sale càng nổ đơn càng âm tiền.
              </p>
            </div>
            {losingDaysCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
                <TrendingDown className="h-3.5 w-3.5" />
                Phát hiện {losingDaysCount} ngày âm lợi nhuận!
              </span>
            )}
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trendChartData}
                margin={{ top: 8, right: 20, left: 8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="shortDate"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                />
                <YAxis
                  tickFormatter={(v) =>
                    `${(Number(v) / 1000000).toFixed(1)}tr`
                  }
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  width={54}
                />
                <ReferenceLine
                  y={0}
                  stroke="#dc2626"
                  strokeDasharray="4 4"
                  label={{
                    value: "Hòa vốn (0₫)",
                    position: "insideBottomRight",
                    fill: "#dc2626",
                    fontSize: 10,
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
                  contentStyle={{
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }} />
                <Line
                  type="monotone"
                  dataKey="gmv"
                  name="Doanh thu (GMV)"
                  stroke="#64748b"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="netPayout"
                  name="Thực nhận về ví"
                  stroke="#0284c7"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="netProfit"
                  name="Lãi ròng (trước Ads)"
                  stroke="#059669"
                  strokeWidth={3}
                  dot={{ r: 3.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Main Chart + Fee Breakdown Table */}
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-3">
          <h3 className="mb-1 text-sm font-bold text-slate-900">
            Dòng tiền từ Doanh thu (GMV) → Thực nhận → Lãi ròng
          </h3>
          <p className="mb-4 text-xs text-slate-500">
            Trực quan hóa các khoản bị khấu trừ trực tiếp trên sàn trước khi tiền về túi chủ shop.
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
                  stroke="#e2e8f0"
                />
                <XAxis
                  type="number"
                  tickFormatter={(v) => `${(Number(v) / 1000000).toFixed(1)}tr`}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={118}
                  tick={{ fontSize: 11, fill: "#334155", fontWeight: 500 }}
                />
                <Tooltip
                  formatter={(value: number | string) => [
                    formatVnd(Number(value)),
                    "Số tiền",
                  ]}
                  contentStyle={{
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={22}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <h3 className="mb-1 text-sm font-bold text-slate-900">
            Chi tiết các khoản bị sàn khấu trừ
          </h3>
          <p className="mb-4 text-xs text-slate-500">
            Tỷ trọng từng loại phí trên tổng GMV ({formatVnd(summary.totalGmv)}).
          </p>
          <div className="divide-y divide-slate-100">
            {feeBreakdown.map((row) => {
              const ratio =
                summary.totalGmv > 0
                  ? ((row.value / summary.totalGmv) * 100).toFixed(1)
                  : "0.0";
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

            {summary.adjustmentCount > 0 && (
              <div className="flex items-center justify-between py-2.5 text-xs">
                <span className="pr-2 font-semibold text-indigo-700">
                  Đền bù / Phạt ngoài đơn ròng ({summary.adjustmentCount} khoản)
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

      {/* Dedicated Adjustments / Compensation / Penalties Breakdown (Feature #5) */}
      {summary.adjustmentCount > 0 && (
        <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Scale className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Khoản Điều chỉnh / Đền bù / Phạt ngoài đơn hàng ({summary.adjustmentCount} giao dịch)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Các khoản sàn cộng đền bù khiếu nại hoặc trừ phạt vận hành trực tiếp vào ví — đã tách riêng để không làm sai lệch số lượng bán &amp; giá vốn SKU.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5">
                <span className="text-emerald-700">Đền bù (+): </span>
                <strong className="font-extrabold text-emerald-800">
                  +{formatVnd(summary.adjustmentCompensationTotal)}
                </strong>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5">
                <span className="text-rose-700">Phạt / Truy thu (-): </span>
                <strong className="font-extrabold text-rose-800">
                  -{formatVnd(summary.adjustmentDeductionTotal)}
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                <span className="text-slate-600">Chênh lệch ròng: </span>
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
                    <th className="px-3.5 py-2.5 text-right">Số tiền cộng / trừ ví</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adjustmentOrders.map((adj) => (
                    <tr
                      key={adj.orderId}
                      onClick={() => onSelectOrder?.(adj)}
                      className={
                        onSelectOrder
                          ? "cursor-pointer hover:bg-indigo-50/40"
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
                        {adj.productName && adj.productName !== adj.skuCode && (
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
            </div>
          )}
        </div>
      )}
    </div>
  );
}
