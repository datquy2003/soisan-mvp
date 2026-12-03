"use client";

import React from "react";
import {
  BarChart,
  Bar,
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
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import type { ReconciliationSummary } from "@/lib/reconcile/types";

interface CashflowTabProps {
  summary: ReconciliationSummary;
  adSpend: number;
  onChangeAdSpend: (val: number) => void;
  highFeeThresholdPct: number;
  onChangeHighFeeThresholdPct: (val: number) => void;
  onJumpToFlags: () => void;
  onJumpToSkus: () => void;
}

export function CashflowTab({
  summary,
  adSpend,
  onChangeAdSpend,
  highFeeThresholdPct,
  onChangeHighFeeThresholdPct,
  onJumpToFlags,
  onJumpToSkus,
}: CashflowTabProps) {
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
    { label: "Phí dịch vụ (Freeship / Voucher Xtra / SFP)", value: summary.totalPlatformFeeService },
    { label: "Phí hạ tầng / Xử lý đơn hàng", value: summary.totalPlatformFeeInfra },
    { label: "Hoa hồng Affiliate (Tiếp thị liên kết)", value: summary.totalAffiliateFee },
    { label: "Chênh lệch cước vận chuyển Shop chịu", value: summary.totalShippingLoss },
    { label: "Thuế GTGT + TNCN sàn khấu trừ hộ", value: summary.totalTaxWithheld },
  ];

  return (
    <div className="space-y-6">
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
            {formatVnd(summary.potentialLeakAmount)}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs font-semibold text-rose-600">
            <span>
              {summary.flaggedOrdersCount} đơn cờ đỏ ({summary.criticalFlagCount} nghiêm trọng)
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
            onChange={(e) => onChangeAdSpend(Math.max(0, Number(e.target.value) || 0))}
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
              onChange={(e) => onChangeHighFeeThresholdPct(Number(e.target.value))}
              className="w-28 accent-slate-900"
            />
            <span className="w-12 text-right text-sm font-bold text-slate-900 tabular-nums">
              {highFeeThresholdPct}%
            </span>
          </div>
        </div>
      </div>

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
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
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
                  formatter={(value: number | string) => [formatVnd(Number(value)), "Số tiền"]}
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
                    <div className="font-bold text-slate-900">{formatVnd(row.value)}</div>
                    <div className="text-[11px] text-slate-400">{ratio}% GMV</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
