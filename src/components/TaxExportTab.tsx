"use client";

import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Download,
  FileSpreadsheet,
  Search,
  Landmark,
  Lock,
  Eye,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import { formatPercent } from "@/lib/i18n/format";
import { PLANS } from "@/lib/payments/vietqr";
import { PaginationBar } from "@/components/PaginationBar";
import { useLocale } from "@/components/LocaleProvider";
import type {
  ReconciledOrder,
  ReconciliationResult,
} from "@/lib/reconcile/types";

const PAGE_SIZE = 50;

interface TaxExportTabProps {
  result: ReconciliationResult;
  canExportExcel?: boolean;
  canWhiteLabel?: boolean;
  whiteLabelBrand?: string;
  onSelectOrder?: (order: ReconciledOrder) => void;
}

export function TaxExportTab({
  result,
  canExportExcel = false,
  canWhiteLabel = false,
  whiteLabelBrand,
  onSelectOrder,
}: TaxExportTabProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(1);
  const { summary, orders } = result;

  useEffect(() => {
    setPage(1);
  }, [deferredQuery, orders]);

  const filteredOrders = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderId.toLowerCase().includes(q) ||
        o.skuCode.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q)
    );
  }, [orders, deferredQuery]);

  const pagedOrders = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, page]);

  const effectiveTaxRate =
    summary.totalGmv > 0
      ? formatPercent(summary.totalTaxWithheld / summary.totalGmv, 2, locale)
      : formatPercent(0, 2, locale);

  return (
    <div className="space-y-6">
      {/* Accountant Export Hero Card */}
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-slate-50 p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
              <Landmark className="h-3.5 w-3.5" />
              {isEn
                ? "Ready for Bookkeeping & E-Commerce Tax Filing"
                : "Sẵn sàng chốt sổ & kê khai thuế TMĐT"}
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">
              {isEn
                ? "Platform-Withheld Tax Ledger & 4-Sheet Accountant Report"
                : "Bảng kê Thuế sàn khấu trừ hộ & Báo cáo Kế toán 4 Sheet"}
            </h3>
            <p className="mt-1 max-w-2xl text-xs text-slate-600">
              {isEn ? (
                <>
                  Exported workbook includes 4 standardized sheets:{" "}
                  <strong>Cashflow_Overview</strong>,{" "}
                  <strong>Red_Flag_Claims</strong>,{" "}
                  <strong>SKU_Profitability</strong>, and{" "}
                  <strong>Detailed_Tax_Ledger</strong> — ready to hand off to
                  your accountant or match bank statements.
                </>
              ) : (
                <>
                  File xuất ra gồm 4 sheet chuẩn hóa:{" "}
                  <strong>Tong_Quan_Dong_Tien</strong>,{" "}
                  <strong>Don_Co_Do_Khieu_Nai</strong>,{" "}
                  <strong>Hieu_Qua_SKU</strong>, và{" "}
                  <strong>Bang_Ke_Thue_Chi_Tiet</strong> — gửi thẳng cho kế toán
                  hoặc đối chiếu sao kê ngân hàng.
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {canExportExcel ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    void import("@/lib/export/accountant-xlsx").then((m) =>
                      m.downloadAccountantExcel(
                        result,
                        "BaoCao_DoiSoat",
                        whiteLabelBrand,
                        locale
                      )
                    )
                  }
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Download className="h-4 w-4" />
                  {isEn
                    ? "Download 4-Sheet Excel Report (.xlsx)"
                    : "Tải Báo cáo Excel 4 Sheet (.xlsx)"}
                </button>
                {whiteLabelBrand?.trim() ? (
                  <span className="text-[11px] font-semibold text-purple-700">
                    {isEn
                      ? `Agency White-label: branded as "${whiteLabelBrand.trim()}"`
                      : `White-label Agency: in tên "${whiteLabelBrand.trim()}"`}
                  </span>
                ) : canWhiteLabel ? (
                  <Link
                    href="/dashboard"
                    prefetch={false}
                    className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 hover:underline"
                  >
                    {isEn
                      ? "White-label brand not set — Configure now →"
                      : "Chưa cài đặt thương hiệu White-label — Thiết lập ngay →"}
                  </Link>
                ) : null}
              </>
            ) : (
              <div className="flex flex-col items-end gap-1.5">
                <Link
                  href="/pricing"
                  prefetch={false}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-xs font-bold text-white shadow-sm hover:bg-slate-800"
                >
                  <Lock className="h-4 w-4 text-amber-400" />
                  {isEn
                    ? `Unlock Pro (${formatVnd(PLANS.pro.priceVnd, locale)}) to Download 4-Sheet Excel`
                    : `Mở khóa gói Pro (${formatVnd(PLANS.pro.priceVnd, locale)}) để tải Excel 4 Sheet`}
                </Link>
                <span className="text-[11px] text-slate-500">
                  {isEn
                    ? "Free plan previews on web — upgrade to Pro to export accountant Excel files"
                    : "Gói Free chỉ xem trước trên web — nâng cấp Pro để xuất file gửi kế toán"}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 3 Tax KPIs */}
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-indigo-100 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              {isEn
                ? "Total Platform-Withheld Tax"
                : "Tổng thuế sàn đã khấu trừ hộ"}
            </div>
            <div className="mt-1 text-xl font-extrabold text-indigo-700 tabular-nums">
              {formatVnd(summary.totalTaxWithheld, locale)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {isEn
                ? `Equivalent to ${effectiveTaxRate} of total GMV`
                : `Tương đương ${effectiveTaxRate} trên tổng GMV`}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              {isEn
                ? "Total Delivered GMV"
                : "Tổng doanh thu thành công (GMV)"}
            </div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {formatVnd(summary.totalGmv, locale)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {isEn ? "Period:" : "Kỳ:"} {summary.periodStart || "N/A"} →{" "}
              {summary.periodEnd || "N/A"}
              {summary.returnedGmv > 0
                ? isEn
                  ? ` • Excludes ${formatVnd(summary.returnedGmv, locale)} returned/cancelled`
                  : ` • Chưa tính ${formatVnd(summary.returnedGmv, locale)} hoàn/hủy`
                : ""}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              {isEn
                ? "Net Wallet Payout (Matches Bank Statement)"
                : "Tiền thực nhận về ví (Khớp sao kê NH)"}
            </div>
            <div className="mt-1 text-xl font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(summary.totalNetPayout, locale)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {isEn
                ? `${summary.totalOrders} settled transactions`
                : `${summary.totalOrders} giao dịch đã quyết toán`}
            </div>
          </div>
        </div>
      </div>

      {/* Ledger Preview Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <FileSpreadsheet className="h-4 w-4 text-slate-500" />
              <span>
                {isEn
                  ? `Per-Order Breakdown (${filteredOrders.length} orders)`
                  : `Chi tiết từng đơn hàng (${filteredOrders.length} đơn)`}
              </span>
            </div>
            {onSelectOrder && (
              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                <Eye className="h-3 w-3 text-slate-400" />
                <span>
                  {isEn
                    ? "Click any order to inspect full revenue, fees, and COGS breakdown"
                    : "Bấm vào bất kỳ đơn nào để mở phiếu bóc tách doanh thu – phí – giá vốn"}
                </span>
              </div>
            )}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              aria-label={
                isEn
                  ? "Search Order ID or SKU in tax ledger"
                  : "Tìm mã đơn hoặc SKU trong bảng kê thuế"
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isEn ? "Search Order ID or SKU..." : "Tìm mã đơn hoặc SKU..."
              }
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:w-64"
            />
          </div>
        </div>

        <div className="overflow-x-auto [contain:layout_style]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">
                  {isEn ? "Order ID" : "Mã đơn"}
                </th>
                <th className="whitespace-nowrap px-4 py-3">
                  {isEn ? "Settled Date" : "Ngày QT"}
                </th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3 text-right">GMV</th>
                <th className="px-4 py-3 text-right">
                  {isEn ? "Platform Fees" : "Phí sàn"}
                </th>
                <th className="px-4 py-3 text-right">Affiliate</th>
                <th className="px-4 py-3 text-right">
                  {isEn ? "Tax Withheld" : "Thuế trừ hộ"}
                </th>
                <th className="px-4 py-3 text-right">
                  {isEn ? "Net Payout" : "Thực nhận"}
                </th>
                <th className="px-4 py-3 text-right">
                  {isEn ? "Net Profit" : "Lãi ròng"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedOrders.map((o, idx) => (
                <tr
                  key={`${o.orderId}::${o.skuCode}::${(page - 1) * PAGE_SIZE + idx}`}
                  onClick={() => onSelectOrder?.(o)}
                  className={
                    onSelectOrder
                      ? "cursor-pointer hover:bg-indigo-50/40"
                      : "hover:bg-slate-50"
                  }
                >
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-slate-900 underline decoration-slate-300 underline-offset-2">
                    {o.orderId}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-500 tabular-nums">
                    {o.settlementDate || o.orderDate || "-"}
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{o.skuCode}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {formatVnd(o.gmv, locale)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-orange-700">
                    {formatVnd(o.totalPlatformFees, locale)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">
                    {formatVnd(o.affiliateFee, locale)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-indigo-700">
                    {formatVnd(o.taxWithheld, locale)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-900">
                    {formatVnd(o.netPayout, locale)}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                      o.netProfit < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatVnd(o.netProfit, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={page}
          totalItems={filteredOrders.length}
          pageSize={PAGE_SIZE}
          itemUnit={isEn ? "orders" : "đơn hàng"}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
