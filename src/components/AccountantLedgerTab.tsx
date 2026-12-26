"use client";

import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  HelpCircle,
  Eye,
  EyeOff,
  Copy,
  Check,
  FileSpreadsheet,
  Lock,
  AlertTriangle,
  X,
  CheckSquare,
  Info,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import { formatNumber, formatPercent } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/types";
import { generateSelectedOrdersClaimTicket } from "@/lib/reconcile/ticket-templates";
import { PaginationBar } from "@/components/PaginationBar";
import { useLocale } from "@/components/LocaleProvider";
import type { Platform, ReconciledOrder } from "@/lib/reconcile/types";

interface AccountantLedgerTabProps {
  platform: Platform;
  orders: ReconciledOrder[];
  adSpend?: number;
  canExportExcel?: boolean;
  whiteLabelBrand?: string;
  onSelectOrder?: (order: ReconciledOrder) => void;
}

type LedgerFilter =
  | "all"
  | "mismatch"
  | "flagged"
  | "loss"
  | "returned"
  | "adjustment";

interface ColumnDef {
  id: string;
  code: string;
  label: string;
  formula: string;
  optionalZeroHide?: boolean;
  align?: "right" | "center";
  getValue: (o: ReconciledOrder) => number;
}

const PAGE_SIZE = 25;

function formatCompactNumber(val: number, locale: Locale = "vi"): string {
  const rounded = Math.round(val);
  if (rounded === 0) return "";
  return formatNumber(rounded, locale);
}

interface LedgerOrderRowProps {
  rowKey: string;
  order: ReconciledOrder;
  visibleColumns: readonly ColumnDef[];
  isChecked: boolean;
  locale: Locale;
  onToggleSelect: (rowKey: string) => void;
  onSelectOrder?: (order: ReconciledOrder) => void;
}

const LedgerOrderRow = React.memo(function LedgerOrderRow({
  rowKey,
  order,
  visibleColumns,
  isChecked,
  locale,
  onToggleSelect,
  onSelectOrder,
}: LedgerOrderRowProps) {
  const isEn = locale === "en";
  const isUnderpaid =
    order.orderStatus === "completed" &&
    order.gmv > 0 &&
    order.payoutDiscrepancy >= 1000;
  const isOverpaid = order.payoutDiscrepancy <= -1000;
  const rowBg = isChecked
    ? "bg-sky-50/70"
    : isUnderpaid
      ? "bg-rose-50/40"
      : "bg-white hover:bg-slate-50/90";
  const stickyBg = isChecked
    ? "bg-sky-50"
    : isUnderpaid
      ? "bg-rose-50/80"
      : "bg-white group-hover:bg-slate-50";

  const statusPill =
    order.orderStatus === "completed"
      ? {
          label: isEn ? "Delivered" : "Thành công",
          cls: "bg-emerald-600 text-white",
        }
      : order.orderStatus === "returned"
        ? {
            label: isEn ? "Returned" : "Hoàn hàng",
            cls: "bg-rose-600 text-white",
          }
        : order.orderStatus === "adjustment"
          ? {
              label: isEn ? "Adjustment" : "Điều chỉnh",
              cls: "bg-indigo-600 text-white",
            }
          : {
              label: isEn ? "Cancelled" : "Đã hủy",
              cls: "bg-slate-500 text-white",
            };

  const settledPill =
    order.settlementDate || order.orderStatus !== "cancelled"
      ? {
          label: isEn ? "Settled" : "Đã thanh toán",
          cls: "border border-sky-200 bg-sky-50 text-sky-700",
        }
      : {
          label: isEn ? "Pending" : "Chờ quyết toán",
          cls: "border border-amber-200 bg-amber-50 text-amber-800",
        };

  return (
    <tr className={`group ${rowBg}`}>
      {/* Sticky Left Column: Checkbox + [1] Order ID (crisp border instead of per-cell blur shadow) */}
      <td
        className={`sticky left-0 z-10 min-w-[185px] border-r-2 border-slate-200/90 px-3 py-2.5 align-middle ${stickyBg}`}
      >
        <div className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleSelect(rowKey)}
            aria-label={isEn ? `Select order ${order.orderId}` : `Chọn đơn ${order.orderId}`}
            className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 accent-slate-900"
          />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onSelectOrder?.(order)}
              className="inline-flex items-center gap-1 whitespace-nowrap text-left font-mono text-xs font-bold text-slate-900 underline decoration-slate-300 underline-offset-2 hover:text-indigo-700 hover:decoration-indigo-400"
            >
              <span>{order.orderId}</span>
              {order.hasActionableFlag && (
                <AlertTriangle className="h-3 w-3 shrink-0 text-rose-600" />
              )}
            </button>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
              <span className="max-w-[110px] truncate font-medium">
                {order.skuCode}
              </span>
              <span className="shrink-0">•</span>
              <span
                className="shrink-0 whitespace-nowrap tabular-nums"
                title={
                  order.completedDate
                    ? isEn
                      ? `Ordered: ${order.orderDate || "N/A"} • Completed: ${order.completedDate} • Settled: ${order.settlementDate || "N/A"}`
                      : `Đặt: ${order.orderDate || "N/A"} • Hoàn thành: ${order.completedDate} • Quyết toán: ${order.settlementDate || "N/A"}`
                    : undefined
                }
              >
                {order.settlementDate ||
                  order.completedDate ||
                  order.orderDate ||
                  "N/A"}
              </span>
            </div>
          </div>
        </div>
      </td>

      {/* Dynamic Financial Columns [5]..[19] */}
      {visibleColumns.map((col) => {
        const val = col.getValue(order);

        if (col.id === "netPayout") {
          return (
            <td
              key={col.id}
              className={`whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right font-bold tabular-nums ${
                val < 0 ? "text-rose-600" : "text-emerald-600"
              }`}
            >
              {val === 0 ? "0" : formatCompactNumber(val, locale)}
            </td>
          );
        }

        if (col.id === "expectedNetPayout") {
          return (
            <td
              key={col.id}
              className="whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right font-semibold text-slate-800 tabular-nums"
            >
              {val === 0 ? "0" : formatCompactNumber(val, locale)}
            </td>
          );
        }

        if (col.id === "payoutDiscrepancy") {
          return (
            <td
              key={col.id}
              className="whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right tabular-nums"
            >
              {isUnderpaid ? (
                <span className="inline-block rounded-md bg-rose-100 px-2 py-0.5 font-extrabold text-rose-800">
                  +{formatCompactNumber(val, locale)}
                </span>
              ) : isOverpaid ? (
                <span className="inline-block rounded-md bg-sky-100 px-2 py-0.5 font-bold text-sky-800">
                  {formatCompactNumber(val, locale)}
                </span>
              ) : val !== 0 ? (
                <span className="text-[11px] text-slate-400">
                  {val > 0
                    ? `+${formatCompactNumber(val, locale)}`
                    : formatCompactNumber(val, locale)}
                </span>
              ) : (
                <span className="text-slate-300">–</span>
              )}
            </td>
          );
        }

        if (col.id === "shippingDiff") {
          return (
            <td
              key={col.id}
              className={`whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right tabular-nums ${
                val < 0
                  ? "font-semibold text-rose-700"
                  : val > 0
                    ? "text-emerald-700"
                    : "text-slate-300"
              }`}
            >
              {val === 0 ? "–" : formatCompactNumber(val, locale)}
            </td>
          );
        }

        if (col.id === "totalCogs") {
          const missingCogs =
            order.orderStatus === "completed" && order.cogsUnit === null;
          return (
            <td
              key={col.id}
              className="whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right tabular-nums text-slate-700"
            >
              {missingCogs ? (
                <span
                  title={
                    isEn
                      ? "Unit COGS not entered for this SKU in Tab 2"
                      : "Chưa nhập giá vốn cho SKU này ở Tab 2"
                  }
                  className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
                >
                  {isEn ? "Not set" : "Chưa nhập"}
                </span>
              ) : val === 0 ? (
                <span className="text-slate-300">–</span>
              ) : (
                formatCompactNumber(val, locale)
              )}
            </td>
          );
        }

        if (col.id === "gmv") {
          return (
            <td
              key={col.id}
              className="whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right font-semibold text-slate-900 tabular-nums"
            >
              {val === 0 ? (
                <span className="text-slate-300">–</span>
              ) : (
                formatCompactNumber(val, locale)
              )}
            </td>
          );
        }

        return (
          <td
            key={col.id}
            className={`whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right tabular-nums ${
              val === 0 ? "text-slate-300" : "text-slate-700"
            }`}
          >
            {val === 0 ? "–" : formatCompactNumber(val, locale)}
          </td>
        );
      })}

      {/* [20] Net Profit + Stacked % Margin */}
      <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 text-right tabular-nums">
        <div
          className={`font-bold ${
            order.netProfit < 0 ? "text-rose-600" : "text-slate-900"
          }`}
        >
          {order.netProfit === 0 ? "0" : formatCompactNumber(order.netProfit, locale)}
        </div>
        <div
          className={`text-[10px] font-semibold ${
            order.netProfit < 0 ? "text-rose-500" : "text-slate-400"
          }`}
        >
          {order.orderStatus === "completed" && order.gmv > 0
            ? formatPercent(order.profitMargin, 2, locale)
            : order.orderStatus === "adjustment"
              ? isEn
                ? "Adjustment"
                : "Ngoài đơn"
              : order.orderStatus === "returned"
                ? isEn
                  ? "Returned"
                  : "Đơn hoàn"
                : order.orderStatus === "cancelled"
                  ? isEn
                    ? "Cancelled"
                    : "Đã hủy"
                  : "—"}
        </div>
      </td>

      {/* [21] Two Stacked Status Pills */}
      <td className="whitespace-nowrap px-3 py-2 text-center">
        <div className="inline-flex min-w-[92px] flex-col items-center gap-1">
          <span
            className={`w-full rounded-md px-2 py-0.5 text-[10px] font-bold ${statusPill.cls}`}
          >
            {statusPill.label}
          </span>
          <span
            className={`w-full rounded-md px-2 py-0.5 text-[10px] font-semibold ${settledPill.cls}`}
          >
            {settledPill.label}
          </span>
        </div>
      </td>
    </tr>
  );
});

export function AccountantLedgerTab({
  platform,
  orders,
  adSpend = 0,
  canExportExcel = true,
  whiteLabelBrand,
  onSelectOrder,
}: AccountantLedgerTabProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [filter, setFilter] = useState<LedgerFilter>("all");
  const [hideZeroColumns, setHideZeroColumns] = useState(true);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeFormulaCol, setActiveFormulaCol] = useState<ColumnDef | null>(
    null
  );
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [exportingSelected, setExportingSelected] = useState(false);

  const platformExpectedFormula = isEn
    ? platform === "shopee"
      ? "[17] = [16] GMV + [14] Platform Subsidy − [13] Seller Voucher − [11] Coin Cashback − ([5]+[6]+[7A]+[7B]+[7C]) − [7D] Tax − [12] Return Fee + [10] Shipping Diff (Returned orders exclude [16])."
      : "[17] = [16] GMV after Seller Discounts + [14] Platform Subsidy − [11] Coin Cashback − ([5]+[6]+[7A]+[7B]+[7C]) − [7D] Tax − [12] Return Fee + [10] Shipping Diff (Returned orders exclude [16])."
    : platform === "shopee"
      ? "[17] = [16] Tiền hàng + [14] Sàn trợ giá − [13] Voucher Shop − [11] Hoàn xu − ([5]+[6]+[7A]+[7B]+[7C]) − [7D] Thuế − [12] Phí hoàn + [10] Chênh PVC (Đơn hoàn không tính [16])."
      : "[17] = [16] Tiền hàng sau giảm giá Shop + [14] Sàn trợ giá − [11] Hoàn xu − ([5]+[6]+[7A]+[7B]+[7C]) − [7D] Thuế − [12] Phí hoàn + [10] Chênh PVC (Đơn hoàn không tính [16]).";

  const allColumns = useMemo<ColumnDef[]>(
    () => [
      {
        id: "platformFeePayment",
        code: "[5]",
        label: isEn ? "Payment Fee" : "Phí thanh toán",
        formula: isEn
          ? "Transaction / payment processing fee charged on total buyer payment."
          : "Phí giao dịch / thanh toán sàn thu trên tổng giá trị người mua trả.",
        getValue: (o) => o.platformFeePayment,
      },
      {
        id: "platformFeeFixed",
        code: "[6]",
        label: isEn ? "Commission" : "Phí cố định",
        formula: isEn
          ? "Category-based fixed / platform commission fee."
          : "Phí cố định / Hoa hồng nền tảng sàn thu theo ngành hàng.",
        getValue: (o) => o.platformFeeFixed,
      },
      {
        id: "platformFeeService",
        code: "[7A]",
        label: isEn ? "Service Fee" : "Phí dịch vụ",
        formula: isEn
          ? "Enrolled service bundle fees (Freeship Xtra, Voucher Xtra, SFP...)."
          : "Phí các gói dịch vụ đăng ký (Freeship Xtra, Voucher Xtra, SFP...).",
        getValue: (o) => o.platformFeeService,
      },
      {
        id: "platformFeeInfra",
        code: "[7B]",
        label: isEn ? "Infra Fee" : "Phí hạ tầng",
        formula: isEn
          ? "Fixed infrastructure / order handling fee per order."
          : "Phí hạ tầng / Phí xử lý đơn hàng cố định trên mỗi đơn.",
        optionalZeroHide: true,
        getValue: (o) => o.platformFeeInfra,
      },
      {
        id: "affiliateFee",
        code: "[7C]",
        label: "Affiliate",
        formula: isEn
          ? "Affiliate commission (KOC / KOL / AMS) deducted per order."
          : "Hoa hồng Tiếp thị liên kết (KOC / KOL / AMS) khấu trừ trên đơn.",
        optionalZeroHide: true,
        getValue: (o) => o.affiliateFee,
      },
      {
        id: "taxWithheld",
        code: "[7D]",
        label: isEn ? "Tax Withheld" : "Tiền thuế",
        formula: isEn
          ? "VAT + PIT (typically 1.5%) withheld & remitted by the platform under Decree 117."
          : "Thuế GTGT + TNCN (thường 1,5%) sàn khấu trừ nộp thay theo Nghị định 117.",
        getValue: (o) => o.taxWithheld,
      },
      {
        id: "shippingDiff",
        code: "[10]",
        label: isEn ? "Shipping Diff" : "Chênh PVC",
        formula: isEn
          ? "Actual vs estimated shipping discrepancy (negative = extra shipping charged to seller)."
          : "Chênh lệch phí vận chuyển thực tế vs ước tính (Số âm = Shop bị trừ thêm tiền ship).",
        optionalZeroHide: true,
        getValue: (o) => o.shippingDiff,
      },
      {
        id: "sellerCoinCashback",
        code: "[11]",
        label: isEn ? "Coin Cashback" : "Hoàn xu người bán",
        formula: isEn
          ? "Seller-sponsored coin cashback discount granted to buyers."
          : "Chi phí chương trình Hoàn xu do Shop tự tài trợ cho người mua.",
        optionalZeroHide: true,
        getValue: (o) => o.sellerCoinCashback,
      },
      {
        id: "returnFee",
        code: "[12]",
        label: isEn ? "Return Fee" : "Phí hoàn hàng",
        formula: isEn
          ? "Separate return shipping / return handling fee column (when present in file)."
          : "Cước hoàn hàng / phí xử lý trả hàng tách riêng cột (nếu báo cáo sàn có).",
        optionalZeroHide: true,
        getValue: (o) => o.returnFee,
      },
      {
        id: "sellerVoucher",
        code: "[13]",
        label: isEn ? "Seller Voucher" : "Voucher Shop",
        formula: isEn
          ? "Seller-funded discount vouchers / promotions."
          : "Mã giảm giá / Trợ giá do Shop tự phát hành.",
        optionalZeroHide: true,
        getValue: (o) => o.sellerVoucher,
      },
      {
        id: "platformSubsidy",
        code: "[14]",
        label: isEn ? "Platform Subsidy" : "Sàn trợ giá",
        formula: isEn
          ? "Platform subsidy / co-funded reimbursement credited to the seller."
          : "Khoản trợ giá / hoàn bù từ sàn cộng thêm cho Shop (nếu có cột riêng).",
        optionalZeroHide: true,
        getValue: (o) => o.platformSubsidy,
      },
      {
        id: "totalCogs",
        code: "[15]",
        label: isEn ? "COGS" : "Giá vốn",
        formula: isEn
          ? "COGS = Unit SKU COGS (Tab 2) × Quantity (Returned orders = 0₫)."
          : "Giá vốn hàng bán = Giá vốn đơn vị SKU (nhập ở Tab 2) × Số lượng (Đơn hoàn = 0₫).",
        getValue: (o) => o.totalCogs,
      },
      {
        id: "gmv",
        code: "[16]",
        label: isEn ? "GMV" : "Tiền hàng",
        formula: isEn
          ? platform === "shopee"
            ? "Gross merchandise value (GMV) before platform fees & Seller Vouchers."
            : "Subtotal after seller discounts — order revenue after seller-funded discounts."
          : platform === "shopee"
            ? "Tổng giá trị sản phẩm / Doanh thu gộp (GMV) trước khi trừ phí sàn & Voucher Shop."
            : "Subtotal after seller discounts — Doanh thu sau khi đã trừ mã giảm giá của Shop.",
        getValue: (o) => o.gmv,
      },
      {
        id: "expectedNetPayout",
        code: "[17]",
        label: isEn ? "Expected" : "Tiền phải thu",
        formula: platformExpectedFormula,
        getValue: (o) => o.expectedNetPayout,
      },
      {
        id: "netPayout",
        code: "[18]",
        label: isEn ? "Actual Payout" : "Tiền sàn trả",
        formula: isEn
          ? "Actual amount settled / debited to your Seller Wallet in the settlement file."
          : "Số tiền thực tế sàn đã giải ngân / cấn trừ vào Ví Người Bán trong file quyết toán.",
        getValue: (o) => o.netPayout,
      },
      {
        id: "payoutDiscrepancy",
        code: "[19]",
        label: isEn ? "Discrepancy" : "Chênh lệch",
        formula: isEn
          ? "[19] = [17] Expected − [18] Actual Payout. Positive (+) ≥ 1,000₫ means underpaid (auto Red-Flagged); Negative (−) means extra credit."
          : "[19] = [17] Tiền phải thu − [18] Tiền sàn trả. Dương (+) ≥ 1.000₫ là sàn trả THIẾU (tự gắn Cờ Đỏ); Âm (−) là sàn cộng thêm khoản ngoài bảng.",
        getValue: (o) => o.payoutDiscrepancy,
      },
    ],
    [platform, platformExpectedFormula, isEn]
  );

  // Filter counts across all orders
  const filterCounts = useMemo(() => {
    let mismatch = 0;
    let flagged = 0;
    let loss = 0;
    let returned = 0;
    let adjustment = 0;
    for (const o of orders) {
      if (Math.abs(o.payoutDiscrepancy) >= 1000) mismatch++;
      if (o.hasActionableFlag) flagged++;
      if (o.orderStatus === "completed" && o.cogsUnit !== null && o.netProfit < 0)
        loss++;
      if (o.orderStatus === "returned" || o.orderStatus === "cancelled")
        returned++;
      if (o.orderStatus === "adjustment") adjustment++;
    }
    return {
      all: orders.length,
      mismatch,
      flagged,
      loss,
      returned,
      adjustment,
    };
  }, [orders]);

  // Stable per-row identity keys (prevents collisions when multi-SKU orders share one orderId)
  const keyedOrders = useMemo(() => {
    const seen = new Map<string, number>();
    return orders.map((order) => {
      const base = `${order.orderId}::${order.skuCode}`;
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      return { key: `${base}::${count}`, order };
    });
  }, [orders]);

  // Filtered orders
  const filteredRows = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return keyedOrders.filter(({ order: o }) => {
      if (filter === "mismatch" && Math.abs(o.payoutDiscrepancy) < 1000)
        return false;
      if (filter === "flagged" && !o.hasActionableFlag) return false;
      if (
        filter === "loss" &&
        !(o.orderStatus === "completed" && o.cogsUnit !== null && o.netProfit < 0)
      )
        return false;
      if (
        filter === "returned" &&
        o.orderStatus !== "returned" &&
        o.orderStatus !== "cancelled"
      )
        return false;
      if (filter === "adjustment" && o.orderStatus !== "adjustment")
        return false;

      if (q) {
        const hay = `${o.orderId} ${o.skuCode} ${o.productName} ${o.rawStatus}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [keyedOrders, filter, deferredSearchQuery]);

  // Reset page & prune stale selected row keys when dataset/filter changes
  useEffect(() => {
    setPage(1);
  }, [filter, deferredSearchQuery, orders]);

  useEffect(() => {
    const validKeys = new Set(keyedOrders.map((r) => r.key));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validKeys.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [keyedOrders]);

  // Determine which optional columns actually have non-zero data
  const { visibleColumns, hiddenZeroCount } = useMemo(() => {
    if (!hideZeroColumns) {
      return { visibleColumns: allColumns, hiddenZeroCount: 0 };
    }
    let hidden = 0;
    const vis = allColumns.filter((col) => {
      if (!col.optionalZeroHide) return true;
      const hasNonZero = filteredRows.some(({ order: o }) => col.getValue(o) !== 0);
      if (!hasNonZero) {
        hidden++;
        return false;
      }
      return true;
    });
    return { visibleColumns: vis, hiddenZeroCount: hidden };
  }, [allColumns, filteredRows, hideZeroColumns]);

  // Aggregated totals across ALL filtered orders (GMV counts completed sales only, synced with Tab 1 & Tab 5)
  const totals = useMemo(() => {
    const colSums: Record<string, number> = {};
    for (const col of allColumns) colSums[col.id] = 0;

    let netProfit = 0;
    let gmv = 0;
    let returnedGmv = 0;
    let expectedPayout = 0;
    let netPayout = 0;
    let discrepancy = 0;
    let underpaidCount = 0;
    let underpaidAmount = 0;

    for (const { order: o } of filteredRows) {
      const countedGmv = o.orderStatus === "completed" ? o.gmv : 0;
      const retGmv =
        o.orderStatus === "returned" || o.orderStatus === "cancelled"
          ? o.gmv
          : 0;
      for (const col of allColumns) {
        colSums[col.id] += col.id === "gmv" ? countedGmv : col.getValue(o);
      }
      netProfit += o.netProfit;
      gmv += countedGmv;
      returnedGmv += retGmv;
      expectedPayout += o.expectedNetPayout;
      netPayout += o.netPayout;
      discrepancy += o.payoutDiscrepancy;
      if (o.orderStatus === "completed" && o.gmv > 0 && o.payoutDiscrepancy >= 1000) {
        underpaidCount++;
        underpaidAmount += o.payoutDiscrepancy;
      }
    }

    return {
      colSums,
      netProfit,
      gmv,
      returnedGmv,
      expectedPayout,
      netPayout,
      discrepancy,
      underpaidCount,
      underpaidAmount,
      profitMargin: gmv > 0 ? netProfit / gmv : 0,
    };
  }, [allColumns, filteredRows]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, page]);

  const selectedOrders = useMemo(
    () =>
      selectedIds.size === 0
        ? []
        : keyedOrders
            .filter((r) => selectedIds.has(r.key))
            .map((r) => r.order),
    [keyedOrders, selectedIds]
  );

  const selectedTotals = useMemo(() => {
    if (selectedOrders.length === 0) return { payout: 0, leak: 0 };
    let payout = 0;
    let leak = 0;
    for (const o of selectedOrders) {
      payout += o.netPayout;
      leak += Math.max(o.estimatedLeakAmount, Math.max(0, o.payoutDiscrepancy));
    }
    return { payout, leak };
  }, [selectedOrders]);

  const allOnPageSelected =
    pagedRows.length > 0 &&
    pagedRows.every((r) => selectedIds.has(r.key));

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const r of pagedRows) next.delete(r.key);
      } else {
        for (const r of pagedRows) next.add(r.key);
      }
      return next;
    });
  };

  const toggleSelectOne = useCallback((rowKey: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  }, []);

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredRows.map((r) => r.key)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleCopySelectedTicket = async () => {
    if (selectedOrders.length === 0) return;
    const ticket = generateSelectedOrdersClaimTicket(platform, selectedOrders, locale);
    const fullText = `${ticket.title}\n\n${ticket.body}`;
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
    setCopiedTicket(true);
    setTimeout(() => setCopiedTicket(false), 2500);
  };

  const handleExportSelectedExcel = async () => {
    if (selectedOrders.length === 0 || !canExportExcel) return;
    setExportingSelected(true);
    try {
      const mod = await import("@/lib/export/accountant-xlsx");
      mod.downloadSelectedOrdersExcel(
        platform,
        selectedOrders,
        whiteLabelBrand,
        locale
      );
    } finally {
      setExportingSelected(false);
    }
  };

  const profitFormulaDef: ColumnDef = {
    id: "netProfit",
    code: "[20]",
    label: isEn ? "Profit" : "Lợi nhuận",
    formula: isEn
      ? "[20] = [18] Actual Payout − [15] COGS (order-level profit before period Ad Spend). Second line shows Profit Margin = [20] ÷ [16] GMV."
      : "[20] = [18] Tiền sàn trả − [15] Giá vốn (lợi nhuận theo từng đơn, chưa trừ chi phí Ads toàn kỳ). Dòng dưới là % Biên lợi nhuận = [20] ÷ [16] Tiền hàng.",
    getValue: (o) => o.netProfit,
  };

  const statusFormulaDef: ColumnDef = {
    id: "status",
    code: "[21]",
    label: isEn ? "Platform Status" : "Trạng thái sàn",
    formula: isEn
      ? "Top pill: Order status (Delivered / Returned / Cancelled / Adjustment). Bottom pill: Settlement status."
      : "Thẻ trên: Trạng thái đơn hàng (Thành công / Hoàn hàng / Đã hủy / Điều chỉnh). Thẻ dưới: Trạng thái quyết toán về ví sàn.",
    getValue: () => 0,
  };

  const filterPills: { key: LedgerFilter; label: string; count: number; alert?: boolean }[] = [
    { key: "all", label: isEn ? "All" : "Tất cả", count: filterCounts.all },
    {
      key: "mismatch",
      label: isEn ? "Discrepancy [19]" : "Lệch tiền [19]",
      count: filterCounts.mismatch,
      alert: filterCounts.mismatch > 0,
    },
    {
      key: "flagged",
      label: isEn ? "Red Flagged" : "Có Cờ Đỏ",
      count: filterCounts.flagged,
      alert: filterCounts.flagged > 0,
    },
    { key: "loss", label: isEn ? "Losing Orders" : "Đơn lỗ ròng", count: filterCounts.loss },
    {
      key: "returned",
      label: isEn ? "Returned / Cancelled" : "Đơn hoàn / Hủy",
      count: filterCounts.returned,
    },
    ...(filterCounts.adjustment > 0
      ? [
          {
            key: "adjustment" as const,
            label: isEn ? "Adjustments" : "Đền bù / Phạt",
            count: filterCounts.adjustment,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {/* Compact 4-KPI Audit Bar */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">
            {isEn
              ? `Delivered GMV [16] (${formatNumber(filteredRows.length, locale)} rows)`
              : `Tiền hàng thành công [16] (${formatNumber(filteredRows.length, locale)} dòng)`}
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
            {formatVnd(totals.gmv, locale)}
          </div>
          {totals.returnedGmv > 0 && (
            <div className="mt-0.5 text-[10px] font-medium text-slate-400 tabular-nums">
              {isEn
                ? `+ ${formatVnd(totals.returnedGmv, locale)} returned/cancelled (excluded from GMV)`
                : `+ ${formatVnd(totals.returnedGmv, locale)} đơn hoàn/hủy (không tính GMV)`}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">
            {isEn ? "Expected [17] vs Actual [18]" : "Phải thu [17] vs Sàn trả [18]"}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(totals.netPayout, locale)}
            </span>
            <span className="text-[11px] font-medium text-slate-400 tabular-nums">
              / {formatVnd(totals.expectedPayout, locale)}
            </span>
          </div>
        </div>

        <div
          className={`rounded-xl border p-3.5 shadow-2xs ${
            totals.underpaidCount > 0
              ? "border-rose-300 bg-rose-50/70"
              : "border-emerald-200 bg-emerald-50/50"
          }`}
        >
          <div
            className={`text-[11px] font-semibold ${
              totals.underpaidCount > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {isEn ? "Payout Discrepancy [19]" : "Chênh lệch tiền sàn trả [19]"}
          </div>
          <div
            className={`mt-1 text-lg font-extrabold tabular-nums ${
              totals.underpaidCount > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {totals.underpaidCount > 0
              ? isEn
                ? `Short ${formatVnd(totals.underpaidAmount, locale)}`
                : `Thiếu ${formatVnd(totals.underpaidAmount, locale)}`
              : totals.discrepancy === 0
                ? isEn
                  ? "Exact Match 0₫"
                  : "Khớp chuẩn 0₫"
                : formatVnd(totals.discrepancy, locale)}
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-slate-500">
            {totals.underpaidCount > 0
              ? isEn
                ? `${totals.underpaidCount} underpaid order(s) ≥ 1,000₫`
                : `${totals.underpaidCount} đơn sàn trả thiếu ≥ 1.000₫`
              : isEn
                ? "No abnormal underpaid orders detected"
                : "Không phát hiện đơn trả thiếu bất thường"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">
            {isEn ? "Order Profit [20] & Margin" : "Lợi nhuận theo đơn [20] & Biên lãi"}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-lg font-extrabold tabular-nums ${
                totals.netProfit < 0 ? "text-rose-600" : "text-slate-900"
              }`}
            >
              {formatVnd(totals.netProfit, locale)}
            </span>
            {totals.gmv > 0 && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  totals.netProfit < 0
                    ? "bg-rose-100 text-rose-700"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {formatPercent(totals.profitMargin, 2, locale)}
              </span>
            )}
          </div>
          {adSpend > 0 && (
            <div className="mt-1 text-[10px] font-medium text-slate-500 tabular-nums">
              {filter === "all" && !deferredSearchQuery.trim() ? (
                <>
                  {isEn ? `After Ads (−${formatVnd(adSpend, locale)}): ` : `Sau Ads (−${formatVnd(adSpend, locale)}): `}
                  <strong
                    className={
                      totals.netProfit - adSpend < 0
                        ? "text-rose-600"
                        : "text-emerald-700"
                    }
                  >
                    {formatVnd(totals.netProfit - adSpend, locale)}
                  </strong>
                  {totals.gmv > 0
                    ? ` (${formatPercent((totals.netProfit - adSpend) / totals.gmv, 2, locale)})`
                    : ""}
                </>
              ) : isEn ? (
                <>Excludes period Ad Spend ({formatVnd(adSpend, locale)})</>
              ) : (
                <>Chưa trừ chi phí Ads toàn kỳ ({formatVnd(adSpend, locale)})</>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Toolbar: Search + Quick Filters + Zero-Column Toggle */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isEn
                  ? "Search Order ID, SKU, or product name..."
                  : "Tìm mã đơn hàng, mã SKU hoặc tên sản phẩm..."
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                aria-label={isEn ? "Clear search" : "Xóa từ khóa tìm kiếm"}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHideZeroColumns((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                hideZeroColumns
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {hideZeroColumns ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span>{isEn ? "Hide 0₫ cols" : "Ẩn cột 0₫"}</span>
              {hideZeroColumns && hiddenZeroCount > 0 && (
                <span className="rounded-full bg-emerald-200/80 px-1.5 py-0.2 text-[10px] font-extrabold text-emerald-900">
                  {isEn ? `${hiddenZeroCount} hidden` : `đang ẩn ${hiddenZeroCount}`}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterPills.map((pill) => {
              const active = filter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setFilter(pill.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : pill.alert
                        ? "border-rose-200 bg-rose-50/70 text-rose-800 hover:bg-rose-100"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : pill.alert
                          ? "bg-rose-200/70 text-rose-900"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-slate-500">
            {isEn ? (
              <>
                Click <HelpCircle className="inline h-3.5 w-3.5 text-slate-400" /> in column headers for formulas • Click any <strong>Order ID</strong> to inspect breakdown
              </>
            ) : (
              <>
                Bấm dấu <HelpCircle className="inline h-3.5 w-3.5 text-slate-400" /> ở tiêu đề cột để xem công thức • Bấm <strong>Mã đơn</strong> để xem phiếu chi tiết
              </>
            )}
          </span>
        </div>

        {/* Formula Inspector Banner (shown when user clicks any ? button) */}
        {activeFormulaCol && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2.5 text-xs text-indigo-950">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <span className="font-mono font-extrabold text-indigo-700">
                  {activeFormulaCol.code}
                </span>{" "}
                <strong>{activeFormulaCol.label}:</strong>{" "}
                <span className="text-indigo-900">{activeFormulaCol.formula}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveFormulaCol(null)}
              className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800"
              aria-label={isEn ? "Close formula note" : "Đóng ghi chú công thức"}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Multi-Select Batch Action Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-slate-900 bg-slate-900 px-4 py-3 text-xs text-white shadow-lg">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-extrabold">
              <CheckSquare className="h-4 w-4 text-emerald-400" />
              {isEn
                ? `${selectedIds.size} order(s) selected`
                : `Đã chọn ${selectedIds.size} đơn hàng`}
            </span>
            <span className="hidden text-slate-400 sm:inline">•</span>
            <span className="text-slate-300 tabular-nums">
              {isEn ? "Settled: " : "Sàn trả: "}
              <strong className="text-emerald-300">
                {formatVnd(selectedTotals.payout, locale)}
              </strong>
              {selectedTotals.leak > 0 && (
                <>
                  {" "}
                  | {isEn ? "Est. Diff: " : "Ước tính lệch: "}
                  <strong className="text-rose-300">
                    {formatVnd(selectedTotals.leak, locale)}
                  </strong>
                </>
              )}
            </span>
            {filteredRows.length > selectedIds.size && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-white/20"
              >
                {isEn
                  ? `Select all ${filteredRows.length} filtered orders`
                  : `Chọn cả ${filteredRows.length} đơn đang lọc`}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySelectedTicket()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500"
            >
              {copiedTicket ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  {isEn
                    ? `Copied Ticket (${selectedIds.size} orders)!`
                    : `Đã Copy Ticket (${selectedIds.size} đơn)!`}
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  {isEn
                    ? `Copy Claim Ticket (${selectedIds.size})`
                    : `Copy Ticket khiếu nại (${selectedIds.size} đơn)`}
                </>
              )}
            </button>

            {canExportExcel ? (
              <button
                type="button"
                disabled={exportingSelected}
                onClick={() => void handleExportSelectedExcel()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {exportingSelected
                  ? isEn
                    ? "Exporting..."
                    : "Đang xuất..."
                  : isEn
                    ? `Export Excel (${selectedIds.size})`
                    : `Xuất Excel (${selectedIds.size} đơn)`}
              </button>
            ) : (
              <Link
                href="/pricing"
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                <Lock className="h-3.5 w-3.5" />
                {isEn ? "Unlock Pro to Export Excel" : "Mở Pro để xuất Excel"}
              </Link>
            )}

            <button
              type="button"
              onClick={clearSelection}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              {isEn ? "Clear" : "Bỏ chọn"}
            </button>
          </div>
        </div>
      )}

      {/* Accountant Grid Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {filteredRows.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-bold text-slate-700">
              {isEn
                ? "No orders match your current filter."
                : "Không có đơn hàng nào khớp với bộ lọc hiện tại."}
            </p>
            <button
              type="button"
              onClick={() => {
                setFilter("all");
                setSearchQuery("");
              }}
              className="mt-3 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {isEn ? "Reset Filters" : "Đặt lại bộ lọc"}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto [contain:layout_style]">
            <table className="w-full border-collapse text-xs">
              <thead>
                {/* Row 1: Column Labels + Formula ? icons */}
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-20 border-r-2 border-slate-200/90 bg-slate-50 px-3 py-2.5 text-left align-middle"
                  >
                    <div className="flex items-center gap-2.5 min-w-[168px]">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        aria-label={
                          isEn
                            ? "Select all orders on this page"
                            : "Chọn tất cả đơn trên trang này"
                        }
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-slate-900"
                      />
                      <div>
                        <div className="font-bold text-slate-800">
                          {isEn ? "Order ID" : "Mã đơn hàng"}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] font-extrabold text-slate-500">
                          [1]
                        </div>
                      </div>
                    </div>
                  </th>

                  {visibleColumns.map((col) => {
                    const isActiveTip = activeFormulaCol?.id === col.id;
                    return (
                      <th
                        key={col.id}
                        className={`whitespace-nowrap border-r border-slate-200/70 px-3 pt-2.5 pb-1 text-right align-bottom ${
                          col.id === "payoutDiscrepancy"
                            ? "bg-rose-50/50"
                            : col.id === "netPayout"
                              ? "bg-emerald-50/40"
                              : ""
                        }`}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <span>{col.label}</span>
                          <button
                            type="button"
                            title={`${col.code} ${col.label}: ${col.formula}`}
                            onClick={() =>
                              setActiveFormulaCol(isActiveTip ? null : col)
                            }
                            className={`rounded-full p-0.5 transition ${
                              isActiveTip
                                ? "bg-indigo-600 text-white"
                                : "text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            }`}
                            aria-label={
                              isEn ? `View formula for ${col.label}` : `Xem công thức ${col.label}`
                            }
                          >
                            <HelpCircle className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                    );
                  })}

                  {/* [20] Profit + Margin */}
                  <th className="whitespace-nowrap border-r border-slate-200/70 px-3 pt-2.5 pb-1 text-right align-bottom">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span>{profitFormulaDef.label}</span>
                      <button
                        type="button"
                        title={`${profitFormulaDef.code} ${profitFormulaDef.label}: ${profitFormulaDef.formula}`}
                        onClick={() =>
                          setActiveFormulaCol(
                            activeFormulaCol?.id === "netProfit"
                              ? null
                              : profitFormulaDef
                          )
                        }
                        className={`rounded-full p-0.5 transition ${
                          activeFormulaCol?.id === "netProfit"
                            ? "bg-indigo-600 text-white"
                            : "text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        }`}
                        aria-label={isEn ? "View Profit formula" : "Xem công thức Lợi nhuận"}
                      >
                        <HelpCircle className="h-3 w-3" />
                      </button>
                    </div>
                  </th>

                  {/* [21] Platform Status */}
                  <th className="whitespace-nowrap px-3 pt-2.5 pb-1 text-center align-bottom">
                    <div className="inline-flex items-center justify-center gap-1">
                      <span>{statusFormulaDef.label}</span>
                      <button
                        type="button"
                        title={`${statusFormulaDef.code} ${statusFormulaDef.label}: ${statusFormulaDef.formula}`}
                        onClick={() =>
                          setActiveFormulaCol(
                            activeFormulaCol?.id === "status"
                              ? null
                              : statusFormulaDef
                          )
                        }
                        className={`rounded-full p-0.5 transition ${
                          activeFormulaCol?.id === "status"
                            ? "bg-indigo-600 text-white"
                            : "text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        }`}
                        aria-label={
                          isEn
                            ? "Explain Platform Status"
                            : "Xem giải thích Trạng thái sàn"
                        }
                      >
                        <HelpCircle className="h-3 w-3" />
                      </button>
                    </div>
                  </th>
                </tr>

                {/* Row 2: Numbered Column Codes [5]..[21] */}
                <tr className="border-b border-slate-200 bg-slate-100/80 font-mono text-[10px] font-extrabold text-slate-500">
                  {visibleColumns.map((col) => (
                    <th
                      key={`${col.id}-code`}
                      className={`border-r border-slate-200/70 px-3 py-1.5 text-right ${
                        col.id === "payoutDiscrepancy"
                          ? "bg-rose-50/70 text-rose-700"
                          : col.id === "netPayout"
                            ? "bg-emerald-50/60 text-emerald-700"
                            : ""
                      }`}
                    >
                      {col.code}
                    </th>
                  ))}
                  <th className="border-r border-slate-200/70 px-3 py-1.5 text-right">
                    [20]
                  </th>
                  <th className="px-3 py-1.5 text-center">[21]</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {pagedRows.map(({ key, order }) => (
                  <LedgerOrderRow
                    key={key}
                    rowKey={key}
                    order={order}
                    visibleColumns={visibleColumns}
                    isChecked={selectedIds.has(key)}
                    locale={locale}
                    onToggleSelect={toggleSelectOne}
                    onSelectOrder={onSelectOrder}
                  />
                ))}
              </tbody>

              {/* Summary Footer Row across ALL filtered orders */}
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
                  <td className="sticky left-0 z-10 border-r-2 border-slate-200/90 bg-slate-100 px-3 py-3 text-left">
                    <div className="text-[11px] uppercase tracking-wide text-slate-800">
                      {isEn
                        ? `TOTAL (${formatNumber(filteredRows.length, locale)} rows)`
                        : `TỔNG CỘNG (${formatNumber(filteredRows.length, locale)} dòng)`}
                    </div>
                  </td>

                  {visibleColumns.map((col) => {
                    const sumVal = totals.colSums[col.id] ?? 0;
                    const colorCls =
                      col.id === "netPayout"
                        ? sumVal < 0
                          ? "text-rose-700"
                          : "text-emerald-700"
                        : col.id === "payoutDiscrepancy"
                          ? sumVal >= 1000
                            ? "text-rose-700"
                            : sumVal <= -1000
                              ? "text-sky-700"
                              : "text-slate-600"
                          : "text-slate-900";
                    return (
                      <td
                        key={`${col.id}-total`}
                        className={`whitespace-nowrap border-r border-slate-200/70 px-3 py-3 text-right tabular-nums ${colorCls}`}
                      >
                        {sumVal === 0 ? "0" : formatCompactNumber(sumVal, locale)}
                      </td>
                    );
                  })}

                  <td className="whitespace-nowrap border-r border-slate-200/70 px-3 py-2.5 text-right tabular-nums">
                    <div
                      className={
                        totals.netProfit < 0
                          ? "text-rose-700"
                          : "text-emerald-800"
                      }
                    >
                      {totals.netProfit === 0
                        ? "0"
                        : formatCompactNumber(totals.netProfit, locale)}
                    </div>
                    {totals.gmv > 0 && (
                      <div className="text-[10px] font-bold text-slate-500">
                        {formatPercent(totals.profitMargin, 2, locale)}
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-3 text-center text-[10px] font-semibold text-slate-500">
                    {isEn ? "Unit: VND" : "ĐVT: VNĐ"}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <PaginationBar
          currentPage={page}
          totalItems={filteredRows.length}
          pageSize={PAGE_SIZE}
          itemUnit={isEn ? "orders" : "đơn"}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
