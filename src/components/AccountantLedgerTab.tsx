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
import { formatPercentVi } from "@/lib/reconcile/formatters";
import {
  buildLedgerMiddleColumns,
  computeLedgerFooterTotals,
  formatLedgerDateCell,
  getLedgerSettlementBadge,
  LEDGER_FIXED_EDGE_COLUMNS,
  type LedgerColumnDef,
} from "@/lib/reconcile/ledger-columns";
import { generateSelectedOrdersClaimTicket } from "@/lib/reconcile/ticket-templates";
import { PaginationBar } from "@/components/PaginationBar";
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

const PAGE_SIZE = 25;

function formatCompactNumber(val: number): string {
  const rounded = Math.round(val);
  if (rounded === 0) return "";
  return rounded.toLocaleString("vi-VN");
}

function formatPctVi(ratio: number): string {
  return formatPercentVi(ratio, 2);
}

interface LedgerOrderRowProps {
  rowKey: string;
  order: ReconciledOrder;
  visibleColumns: readonly LedgerColumnDef[];
  isChecked: boolean;
  onToggleSelect: (rowKey: string) => void;
  onSelectOrder?: (order: ReconciledOrder) => void;
}

const LedgerOrderRow = React.memo(function LedgerOrderRow({
  rowKey,
  order,
  visibleColumns,
  isChecked,
  onToggleSelect,
  onSelectOrder,
}: LedgerOrderRowProps) {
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
      ? { label: "Thành công", cls: "bg-emerald-600 text-white" }
      : order.orderStatus === "returned"
        ? { label: "Hoàn hàng", cls: "bg-rose-600 text-white" }
        : order.orderStatus === "adjustment"
          ? { label: "Điều chỉnh", cls: "bg-indigo-600 text-white" }
          : { label: "Đã hủy", cls: "bg-slate-500 text-white" };

  const settledMeta = getLedgerSettlementBadge(order);
  const settledPill =
    settledMeta.tone === "settled"
      ? {
          label: settledMeta.label,
          cls: "border border-sky-200 bg-sky-50 text-sky-700",
        }
      : {
          label: settledMeta.label,
          cls: "border border-slate-200 bg-slate-100 text-slate-600",
        };
  const dateCell = formatLedgerDateCell(order);

  return (
    <tr className={`group ${rowBg}`}>
      {/* Sticky Left Column: Checkbox + [1] Order ID (compact capped width on mobile so right-edge totals never clip) */}
      <td
        className={`sticky left-0 z-10 w-[132px] min-w-[132px] max-w-[132px] border-r-2 border-slate-200/90 px-2 py-2.5 align-middle sm:w-auto sm:min-w-[185px] sm:max-w-none sm:px-3 ${stickyBg}`}
      >
        <div className="flex items-start gap-1.5 sm:gap-2.5">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleSelect(rowKey)}
            aria-label={`Chọn đơn ${order.orderId}`}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-slate-900 sm:h-4 sm:w-4"
          />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onSelectOrder?.(order)}
              title={order.orderId}
              className="inline-flex max-w-full items-center gap-1 whitespace-nowrap text-left font-mono text-[11px] font-bold text-slate-900 underline decoration-slate-300 underline-offset-2 hover:text-indigo-700 hover:decoration-indigo-400 sm:text-xs"
            >
              <span className="truncate">{order.orderId}</span>
              {order.hasActionableFlag && (
                <AlertTriangle className="h-3 w-3 shrink-0 text-rose-600" />
              )}
            </button>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
              <span
                title={order.productName || order.skuCode}
                className="max-w-[96px] truncate font-medium sm:max-w-[155px]"
              >
                {order.skuCode}
              </span>
            </div>
          </div>
        </div>
      </td>

      {/* Dynamic Middle Columns [2]..[19] */}
      {visibleColumns.map((col) => {
        if (col.id === "settlementDate") {
          return (
            <td
              key={col.id}
              title={dateCell.tooltip}
              className="whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-center text-[11px] font-medium text-slate-600 tabular-nums"
            >
              {dateCell.display}
            </td>
          );
        }

        const val = col.getValue(order);

        if (col.id === "quantity") {
          return (
            <td
              key={col.id}
              className={`whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right tabular-nums ${
                order.orderStatus === "adjustment" || val === 0
                  ? "text-slate-300"
                  : order.orderStatus === "returned" ||
                      order.orderStatus === "cancelled"
                    ? "font-medium text-slate-400"
                    : "font-semibold text-slate-800"
              }`}
            >
              {order.orderStatus === "adjustment" || val === 0
                ? "–"
                : val.toLocaleString("vi-VN")}
            </td>
          );
        }

        if (col.id === "netPayout") {
          return (
            <td
              key={col.id}
              className={`whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right font-bold tabular-nums ${
                val < 0 ? "text-rose-600" : "text-emerald-600"
              }`}
            >
              {val === 0 ? "0" : formatCompactNumber(val)}
            </td>
          );
        }

        if (col.id === "expectedNetPayout") {
          return (
            <td
              key={col.id}
              className="whitespace-nowrap border-r border-slate-100 px-3 py-2.5 text-right font-semibold text-slate-800 tabular-nums"
            >
              {val === 0 ? "0" : formatCompactNumber(val)}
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
                  +{formatCompactNumber(val)}
                </span>
              ) : isOverpaid ? (
                <span className="inline-block rounded-md bg-sky-100 px-2 py-0.5 font-bold text-sky-800">
                  {formatCompactNumber(val)}
                </span>
              ) : val !== 0 ? (
                <span className="text-[11px] text-slate-400">
                  {val > 0
                    ? `+${formatCompactNumber(val)}`
                    : formatCompactNumber(val)}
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
              {val === 0 ? "–" : formatCompactNumber(val)}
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
                  title="Chưa nhập giá vốn cho SKU này ở Tab 2"
                  className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
                >
                  Chưa nhập
                </span>
              ) : val === 0 ? (
                <span className="text-slate-300">–</span>
              ) : (
                formatCompactNumber(val)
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
                formatCompactNumber(val)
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
            {val === 0 ? "–" : formatCompactNumber(val)}
          </td>
        );
      })}

      {/* [20] Net Profit + Stacked % Margin */}
      <td className="whitespace-nowrap border-r border-slate-100 px-2 py-2 text-right tabular-nums sm:px-3">
        <div
          className={`font-bold ${
            order.netProfit < 0 ? "text-rose-600" : "text-slate-900"
          }`}
        >
          {order.netProfit === 0 ? "0" : formatCompactNumber(order.netProfit)}
        </div>
        <div
          className={`text-[10px] font-semibold ${
            order.netProfit < 0 ? "text-rose-500" : "text-slate-400"
          }`}
        >
          {order.orderStatus === "completed" && order.gmv > 0
            ? formatPctVi(order.profitMargin)
            : order.orderStatus === "adjustment"
              ? "Ngoài đơn"
              : order.orderStatus === "returned"
                ? "Đơn hoàn"
                : order.orderStatus === "cancelled"
                  ? "Đã hủy"
                  : "—"}
        </div>
      </td>

      {/* [21] Two Stacked Status Pills */}
      <td className="whitespace-nowrap px-2 py-2 text-center sm:px-3">
        <div className="inline-flex min-w-[78px] flex-col items-center gap-1 sm:min-w-[92px]">
          <span
            className={`w-full whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold sm:px-2 ${statusPill.cls}`}
          >
            {statusPill.label}
          </span>
          <span
            className={`w-full whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold sm:px-2 ${settledPill.cls}`}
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
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [filter, setFilter] = useState<LedgerFilter>("all");
  const [hideZeroColumns, setHideZeroColumns] = useState(true);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeFormulaCol, setActiveFormulaCol] =
    useState<LedgerColumnDef | null>(null);
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [exportingSelected, setExportingSelected] = useState(false);
  const [exportedSelectedDone, setExportedSelectedDone] = useState(false);

  const allColumns = useMemo<LedgerColumnDef[]>(
    () => buildLedgerMiddleColumns(platform),
    [platform]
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

  // Aggregated totals across ALL filtered orders (GMV & SL count completed sales, synced with Tab 1, Tab 2 & Tab 5)
  const totals = useMemo(
    () =>
      computeLedgerFooterTotals(
        filteredRows.map((r) => r.order),
        allColumns
      ),
    [allColumns, filteredRows]
  );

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
    const ticket = generateSelectedOrdersClaimTicket(platform, selectedOrders);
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
      mod.downloadSelectedOrdersExcel(platform, selectedOrders, whiteLabelBrand);
      setExportedSelectedDone(true);
      window.setTimeout(() => setExportedSelectedDone(false), 2600);
    } finally {
      setExportingSelected(false);
    }
  };

  const profitFormulaDef: LedgerColumnDef = LEDGER_FIXED_EDGE_COLUMNS.netProfit;
  const statusFormulaDef: LedgerColumnDef =
    LEDGER_FIXED_EDGE_COLUMNS.platformStatus;

  const filterPills: { key: LedgerFilter; label: string; count: number; alert?: boolean }[] = [
    { key: "all", label: "Tất cả", count: filterCounts.all },
    {
      key: "mismatch",
      label: "Lệch tiền [19]",
      count: filterCounts.mismatch,
      alert: filterCounts.mismatch > 0,
    },
    {
      key: "flagged",
      label: "Có Cờ Đỏ",
      count: filterCounts.flagged,
      alert: filterCounts.flagged > 0,
    },
    { key: "loss", label: "Đơn lỗ ròng", count: filterCounts.loss },
    { key: "returned", label: "Đơn hoàn / Hủy", count: filterCounts.returned },
    ...(filterCounts.adjustment > 0
      ? [
          {
            key: "adjustment" as const,
            label: "Đền bù / Phạt",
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
            Tiền hàng thành công [16] ({filteredRows.length.toLocaleString("vi-VN")} dòng)
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
            {formatVnd(totals.gmv)}
          </div>
          {totals.returnedGmv > 0 && (
            <div className="mt-0.5 text-[10px] font-medium text-slate-400 tabular-nums">
              + {formatVnd(totals.returnedGmv)} đơn hoàn/hủy (không tính GMV)
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">
            Phải thu [17] vs Sàn trả [18]
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-extrabold text-emerald-700 tabular-nums">
              {formatVnd(totals.netPayout)}
            </span>
            <span className="text-[11px] font-medium text-slate-400 tabular-nums">
              / {formatVnd(totals.expectedPayout)}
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
            Chênh lệch tiền sàn trả [19]
          </div>
          <div
            className={`mt-1 text-lg font-extrabold tabular-nums ${
              totals.underpaidCount > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {totals.underpaidCount > 0
              ? `Thiếu ${formatVnd(totals.underpaidAmount)}`
              : totals.discrepancy === 0
                ? "Khớp chuẩn 0₫"
                : formatVnd(totals.discrepancy)}
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-slate-500">
            {totals.underpaidCount > 0
              ? `${totals.underpaidCount} đơn sàn trả thiếu ≥ 1.000₫`
              : "Không phát hiện đơn trả thiếu bất thường"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="text-[11px] font-semibold text-slate-500">
            Lợi nhuận theo đơn [20] &amp; Biên lãi
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-lg font-extrabold tabular-nums ${
                totals.netProfit < 0 ? "text-rose-600" : "text-slate-900"
              }`}
            >
              {formatVnd(totals.netProfit)}
            </span>
            {totals.gmv > 0 && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  totals.netProfit < 0
                    ? "bg-rose-100 text-rose-700"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {formatPctVi(totals.profitMargin)}
              </span>
            )}
          </div>
          {adSpend > 0 && (
            <div className="mt-1 text-[10px] font-medium text-slate-500 tabular-nums">
              {filter === "all" && !deferredSearchQuery.trim() ? (
                <>
                  Sau Ads (−{formatVnd(adSpend)}):{" "}
                  <strong
                    className={
                      totals.netProfit - adSpend < 0
                        ? "text-rose-600"
                        : "text-emerald-700"
                    }
                  >
                    {formatVnd(totals.netProfit - adSpend)}
                  </strong>
                  {totals.gmv > 0
                    ? ` (${formatPctVi((totals.netProfit - adSpend) / totals.gmv)})`
                    : ""}
                </>
              ) : (
                <>Chưa trừ chi phí Ads toàn kỳ ({formatVnd(adSpend)})</>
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
              placeholder="Tìm mã đơn hàng, mã SKU hoặc tên sản phẩm..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                aria-label="Xóa từ khóa tìm kiếm"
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
              <span>Ẩn cột 0₫</span>
              {hideZeroColumns && hiddenZeroCount > 0 && (
                <span className="inline-flex items-center whitespace-nowrap rounded-full bg-emerald-200/80 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-900">
                  đang ẩn {hiddenZeroCount}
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
            Bấm dấu <HelpCircle className="inline h-3.5 w-3.5 text-slate-400" /> ở tiêu đề cột để xem công thức • Bấm <strong>Mã đơn</strong> để xem phiếu chi tiết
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
              aria-label="Đóng ghi chú công thức"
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
              Đã chọn {selectedIds.size} đơn hàng
            </span>
            <span className="hidden text-slate-400 sm:inline">•</span>
            <span className="text-slate-300 tabular-nums">
              Sàn trả:{" "}
              <strong className="text-emerald-300">
                {formatVnd(selectedTotals.payout)}
              </strong>
              {selectedTotals.leak > 0 && (
                <>
                  {" "}
                  | Ước tính lệch:{" "}
                  <strong className="text-rose-300">
                    {formatVnd(selectedTotals.leak)}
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
                Chọn cả {filteredRows.length} đơn đang lọc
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
                  Đã Copy Ticket ({selectedIds.size} đơn)!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Ticket khiếu nại ({selectedIds.size} đơn)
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
                {exportedSelectedDone ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Đã tải Excel ({selectedIds.size} đơn)!
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {exportingSelected
                      ? "Đang xuất..."
                      : `Xuất Excel (${selectedIds.size} đơn)`}
                  </>
                )}
              </button>
            ) : (
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                <Lock className="h-3.5 w-3.5" />
                Mở Pro để xuất Excel
              </Link>
            )}

            <button
              type="button"
              onClick={clearSelection}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              Bỏ chọn
            </button>
          </div>
        </div>
      )}

      {/* Accountant Grid Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {filteredRows.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-bold text-slate-700">
              Không có đơn hàng nào khớp với bộ lọc hiện tại.
            </p>
            <button
              type="button"
              onClick={() => {
                setFilter("all");
                setSearchQuery("");
              }}
              className="mt-3 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Đặt lại bộ lọc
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
                    className="sticky left-0 z-20 w-[132px] min-w-[132px] max-w-[132px] border-r-2 border-slate-200/90 bg-slate-50 px-2 py-2.5 text-left align-middle sm:w-auto sm:min-w-[185px] sm:max-w-none sm:px-3"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2.5">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        aria-label="Chọn tất cả đơn trên trang này"
                        className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-slate-900 sm:h-4 sm:w-4"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-bold text-slate-800">
                          Mã đơn hàng
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] font-extrabold text-slate-500">
                          [1]
                        </div>
                      </div>
                    </div>
                  </th>

                  {visibleColumns.map((col) => {
                    const isActiveTip = activeFormulaCol?.id === col.id;
                    const isCenter = col.align === "center";
                    return (
                      <th
                        key={col.id}
                        className={`whitespace-nowrap border-r border-slate-200/70 px-3 pt-2.5 pb-1 align-bottom ${
                          isCenter ? "text-center" : "text-right"
                        } ${
                          col.id === "payoutDiscrepancy"
                            ? "bg-rose-50/50"
                            : col.id === "netPayout"
                              ? "bg-emerald-50/40"
                              : ""
                        }`}
                      >
                        <div
                          className={`inline-flex items-center gap-1 ${
                            isCenter ? "justify-center" : "justify-end"
                          }`}
                        >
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
                            aria-label={`Xem công thức ${col.label}`}
                          >
                            <HelpCircle className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                    );
                  })}

                  {/* [20] Profit + Margin */}
                  <th className="whitespace-nowrap border-r border-slate-200/70 px-2 pt-2.5 pb-1 text-right align-bottom sm:px-3">
                    <div className="inline-flex items-center justify-end gap-1">
                      <span>Lợi nhuận</span>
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
                        aria-label="Xem công thức Lợi nhuận"
                      >
                        <HelpCircle className="h-3 w-3" />
                      </button>
                    </div>
                  </th>

                  {/* [21] Platform Status */}
                  <th className="whitespace-nowrap px-2 pt-2.5 pb-1 text-center align-bottom sm:px-3">
                    <div className="inline-flex items-center justify-center gap-1">
                      <span>Trạng thái sàn</span>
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
                        aria-label="Xem giải thích Trạng thái sàn"
                      >
                        <HelpCircle className="h-3 w-3" />
                      </button>
                    </div>
                  </th>
                </tr>

                {/* Row 2: Numbered Column Codes [2]..[21] */}
                <tr className="border-b border-slate-200 bg-slate-100/80 font-mono text-[10px] font-extrabold text-slate-500">
                  {visibleColumns.map((col) => (
                    <th
                      key={`${col.id}-code`}
                      className={`border-r border-slate-200/70 px-3 py-1.5 ${
                        col.align === "center" ? "text-center" : "text-right"
                      } ${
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
                  <th className="border-r border-slate-200/70 px-2 py-1.5 text-right sm:px-3">
                    [20]
                  </th>
                  <th className="px-2 py-1.5 text-center sm:px-3">[21]</th>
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
                    onToggleSelect={toggleSelectOne}
                    onSelectOrder={onSelectOrder}
                  />
                ))}
              </tbody>

              {/* Summary Footer Row across ALL filtered orders */}
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-extrabold text-slate-900">
                  <td className="sticky left-0 z-10 w-[132px] min-w-[132px] max-w-[132px] border-r-2 border-slate-200/90 bg-slate-100 px-2 py-2.5 text-left sm:w-auto sm:min-w-[185px] sm:max-w-none sm:px-3 sm:py-3">
                    <div className="text-[11px] leading-tight uppercase tracking-wide text-slate-800">
                      <span>TỔNG CỘNG</span>{" "}
                      <span className="block text-[10px] font-bold normal-case text-slate-500 sm:inline sm:text-[11px] sm:font-extrabold sm:uppercase sm:text-slate-800">
                        ({filteredRows.length.toLocaleString("vi-VN")} dòng)
                      </span>
                    </div>
                  </td>

                  {visibleColumns.map((col) => {
                    if (col.id === "settlementDate") {
                      return (
                        <td
                          key={`${col.id}-total`}
                          className="whitespace-nowrap border-r border-slate-200/70 px-3 py-3 text-center text-[10px] font-semibold text-slate-400"
                        >
                          –
                        </td>
                      );
                    }
                    if (col.id === "quantity") {
                      return (
                        <td
                          key={`${col.id}-total`}
                          className="whitespace-nowrap border-r border-slate-200/70 px-3 py-2.5 text-right tabular-nums"
                        >
                          <div className="text-slate-900">
                            {totals.completedUnits.toLocaleString("vi-VN")}
                          </div>
                          {totals.returnedUnits > 0 && (
                            <div className="text-[10px] font-semibold text-slate-400">
                              +{totals.returnedUnits.toLocaleString("vi-VN")} hoàn
                            </div>
                          )}
                        </td>
                      );
                    }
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
                        {sumVal === 0 ? "0" : formatCompactNumber(sumVal)}
                      </td>
                    );
                  })}

                  <td className="whitespace-nowrap border-r border-slate-200/70 px-2 py-2.5 text-right tabular-nums sm:px-3">
                    <div
                      className={
                        totals.netProfit < 0
                          ? "text-rose-700"
                          : "text-emerald-800"
                      }
                    >
                      {totals.netProfit === 0
                        ? "0"
                        : formatCompactNumber(totals.netProfit)}
                    </div>
                    {totals.gmv > 0 && (
                      <div className="text-[10px] font-bold text-slate-500">
                        {formatPctVi(totals.profitMargin)}
                      </div>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-2 py-3 text-center text-[10px] font-semibold text-slate-500 sm:px-3">
                    ĐVT: VNĐ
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
          itemUnit="đơn"
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
