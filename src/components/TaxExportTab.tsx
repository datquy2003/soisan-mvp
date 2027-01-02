"use client";

import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Download,
  FileSpreadsheet,
  Search,
  Landmark,
  Lock,
  MousePointerClick,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import { formatPercentVi } from "@/lib/reconcile/formatters";
import { PLANS } from "@/lib/payments/vietqr";
import { PaginationBar } from "@/components/PaginationBar";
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
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportedFileName, setExportedFileName] = useState<string | null>(null);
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
      ? formatPercentVi(summary.totalTaxWithheld / summary.totalGmv, 2)
      : "0,00%";

  return (
    <div className="space-y-6">
      {/* Accountant Export Hero Card */}
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-slate-50 p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
              <Landmark className="h-3.5 w-3.5" />
              Sẵn sàng chốt sổ &amp; kê khai thuế TMĐT
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">
              Bảng kê Thuế sàn khấu trừ hộ &amp; Báo cáo Kế toán 4 Sheet
            </h3>
            <p className="mt-1 max-w-2xl text-xs text-slate-600">
              File xuất ra gồm 4 sheet chuẩn hóa:{" "}
              <strong>Tong_Quan_Dong_Tien</strong>,{" "}
              <strong>Don_Co_Do_Khieu_Nai</strong>,{" "}
              <strong>Hieu_Qua_SKU</strong>, và{" "}
              <strong>Bang_Ke_Thue_Chi_Tiet</strong> — gửi thẳng cho kế toán hoặc đối chiếu sao kê ngân hàng.
            </p>
          </div>
          <div className="flex w-full shrink-0 flex-col items-center gap-1.5 sm:w-auto">
            {canExportExcel ? (
              <>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => {
                    setExporting(true);
                    void import("@/lib/export/accountant-xlsx")
                      .then((m) => {
                        const fileName = m.downloadAccountantExcel(
                          result,
                          "BaoCao_DoiSoat",
                          whiteLabelBrand
                        );
                        setExportedFileName(fileName);
                        window.setTimeout(
                          () => setExportedFileName(null),
                          3500
                        );
                      })
                      .finally(() => setExporting(false));
                  }}
                  className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60 sm:w-auto"
                >
                  {exportedFileName ? (
                    <>
                      <Check className="h-4 w-4" />
                      Đã tải Báo cáo Excel 4 Sheet!
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      {exporting
                        ? "Đang tạo file Excel..."
                        : "Tải Báo cáo Excel 4 Sheet (.xlsx)"}
                    </>
                  )}
                </button>
                {exportedFileName && (
                  <span
                    role="status"
                    className="max-w-xs truncate text-center text-[11px] font-bold text-emerald-700"
                    title={exportedFileName}
                  >
                    Đã tải xuống: {exportedFileName}
                  </span>
                )}
                {whiteLabelBrand?.trim() ? (
                  <span className="text-center text-[11px] font-semibold text-purple-700">
                    White-label Agency: in tên &ldquo;{whiteLabelBrand.trim()}&rdquo;
                  </span>
                ) : canWhiteLabel ? (
                  <Link
                    href="/dashboard"
                    className="text-center text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 hover:underline"
                  >
                    Chưa cài đặt thương hiệu White-label — Thiết lập ngay →
                  </Link>
                ) : null}
              </>
            ) : (
              <div className="flex w-full flex-col items-center gap-1.5 sm:w-auto">
                <Link
                  href="/pricing"
                  className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-xs font-bold text-white shadow-sm hover:bg-slate-800 sm:w-auto"
                >
                  <Lock className="h-4 w-4 text-amber-400" />
                  Mở khóa gói Pro ({formatVnd(PLANS.pro.priceVnd)}) để tải Excel 4 Sheet
                </Link>
                <span className="text-center text-[11px] text-slate-500">
                  Gói Free chỉ xem trước trên web — nâng cấp Pro để xuất file gửi kế toán
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 3 Tax KPIs */}
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-indigo-100 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              Tổng thuế sàn đã khấu trừ hộ
            </div>
            <div className="mt-1 text-xl font-extrabold text-indigo-700 tabular-nums">
              {formatVnd(summary.totalTaxWithheld)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Tương đương {effectiveTaxRate} trên tổng GMV
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              Tổng doanh thu thành công (GMV)
            </div>
            <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
              {formatVnd(summary.totalGmv)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Kỳ: {summary.periodStart || "N/A"} → {summary.periodEnd || "N/A"}
              {summary.returnedGmv > 0
                ? ` • Chưa tính ${formatVnd(summary.returnedGmv)} hoàn/hủy`
                : ""}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">
              Tiền thực nhận về ví (Khớp sao kê NH)
            </div>
            <div className="mt-1 text-xl font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(summary.totalNetPayout)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {summary.totalOrders} giao dịch đã quyết toán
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
              <span>Chi tiết từng đơn hàng ({filteredOrders.length} đơn)</span>
            </div>
            {onSelectOrder && (
              <div className="mt-1 flex items-start gap-1.5 text-[11px] text-slate-500">
                <MousePointerClick className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>Bấm vào bất kỳ đơn nào để mở phiếu bóc tách doanh thu – phí – giá vốn</span>
              </div>
            )}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              aria-label="Tìm mã đơn hoặc SKU trong bảng kê thuế"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm mã đơn hoặc SKU..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none sm:w-64"
            />
          </div>
        </div>

        <div className="overflow-x-auto [contain:layout_style]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">Mã đơn</th>
                <th className="whitespace-nowrap px-4 py-3">Ngày QT</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3 text-right">GMV</th>
                <th className="px-4 py-3 text-right">Phí sàn</th>
                <th className="px-4 py-3 text-right">Affiliate</th>
                <th className="px-4 py-3 text-right">Thuế trừ hộ</th>
                <th className="px-4 py-3 text-right">Thực nhận</th>
                <th className="px-4 py-3 text-right">Lãi ròng</th>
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
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{o.skuCode}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                    {formatVnd(o.gmv)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-orange-700">
                    {formatVnd(o.totalPlatformFees)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-rose-600">
                    {formatVnd(o.affiliateFee)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-indigo-700">
                    {formatVnd(o.taxWithheld)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-bold tabular-nums text-slate-900">
                    {formatVnd(o.netPayout)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-2.5 text-right font-bold tabular-nums ${
                      o.netProfit < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatVnd(o.netProfit)}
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
          itemUnit="đơn hàng"
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
