"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  Calendar,
  Check,
  Download,
  FileSpreadsheet,
  Store,
  X,
} from "lucide-react";
import type { AuditSessionRecord, ShopRecord } from "@/lib/db/types";
import { formatVnd } from "@/lib/reconcile/engine";
import {
  countDistinctAssignedShops,
  extractAvailableExportMonths,
  filterAgencyExportSessions,
  getSessionMonthKey,
  UNASSIGNED_SHOP_KEY,
} from "@/lib/export/accountant-xlsx";
import { useLocale } from "@/components/LocaleProvider";
import { formatNumber } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/types";

interface AgencyConsolidatedExportModalProps {
  open: boolean;
  onClose: () => void;
  sessions: AuditSessionRecord[];
  shops: ShopRecord[];
  brandName?: string;
  initialShopFilter?: string;
}

const EN_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatMonthLabel(monthKey: string, locale: Locale): string {
  const [year, month] = monthKey.split("-");
  if (!year || !month) return monthKey;
  if (locale === "en") {
    const mName = EN_MONTH_NAMES[Number(month) - 1] ?? month;
    return `${mName} ${year}`;
  }
  return `Tháng ${Number(month)}/${year}`;
}

export function AgencyConsolidatedExportModal({
  open,
  onClose,
  sessions,
  shops,
  brandName,
  initialShopFilter = "ALL",
}: AgencyConsolidatedExportModalProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const hasUnassigned = useMemo(
    () => sessions.some((s) => !s.shopId),
    [sessions]
  );

  const allShopKeys = useMemo(() => {
    const keys = shops.map((s) => s.id);
    if (hasUnassigned) keys.push(UNASSIGNED_SHOP_KEY);
    return keys;
  }, [shops, hasUnassigned]);

  const availableMonths = useMemo(
    () => extractAvailableExportMonths(sessions),
    [sessions]
  );

  const [selectedShopKeys, setSelectedShopKeys] = useState<Set<string>>(
    () => new Set(allShopKeys)
  );
  const [monthFilter, setMonthFilter] = useState<string>("ALL");
  const [excludedSessionIds, setExcludedSessionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [reportScopeLabel, setReportScopeLabel] = useState("");
  const [exporting, setExporting] = useState(false);

  // Reset modal selection cleanly whenever it opens
  useEffect(() => {
    if (!open) return;

    let initialKeys: string[];
    if (initialShopFilter === "UNASSIGNED" && hasUnassigned) {
      initialKeys = [UNASSIGNED_SHOP_KEY];
    } else if (
      initialShopFilter &&
      initialShopFilter !== "ALL" &&
      shops.some((s) => s.id === initialShopFilter)
    ) {
      initialKeys = [initialShopFilter];
    } else {
      initialKeys = allShopKeys;
    }

    setSelectedShopKeys(new Set(initialKeys));
    setMonthFilter("ALL");
    setExcludedSessionIds(new Set());
    setReportScopeLabel("");
  }, [open, initialShopFilter, allShopKeys, shops, hasUnassigned]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !exporting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, exporting, onClose]);

  const matchingSessions = useMemo(
    () =>
      filterAgencyExportSessions(sessions, {
        selectedShopKeys,
        monthFilter,
      }),
    [sessions, selectedShopKeys, monthFilter]
  );

  const finalSessions = useMemo(
    () => matchingSessions.filter((s) => !excludedSessionIds.has(s.id)),
    [matchingSessions, excludedSessionIds]
  );

  const summaryStats = useMemo(() => {
    const shopCount = countDistinctAssignedShops(finalSessions);
    let unassignedSessionCount = 0;
    let totalOrders = 0;
    let totalGmv = 0;
    let totalProfit = 0;
    for (const s of finalSessions) {
      if (!s.shopId) unassignedSessionCount += 1;
      totalOrders += s.totalOrders;
      totalGmv += s.totalGmv;
      totalProfit += s.totalNetProfit;
    }
    return {
      shopCount,
      unassignedSessionCount,
      totalOrders,
      totalGmv,
      totalProfit,
    };
  }, [finalSessions]);

  const countSessionsForShop = (shopKey: string): number => {
    return sessions.filter((s) => {
      const k = s.shopId ?? UNASSIGNED_SHOP_KEY;
      if (k !== shopKey) return false;
      if (monthFilter !== "ALL" && getSessionMonthKey(s) !== monthFilter) {
        return false;
      }
      return true;
    }).length;
  };

  const toggleShopKey = (shopKey: string) => {
    setSelectedShopKeys((prev) => {
      const next = new Set(prev);
      if (next.has(shopKey)) {
        next.delete(shopKey);
      } else {
        next.add(shopKey);
      }
      return next;
    });
    // Clear manual session exclusions for this shop so toggling it back on selects cleanly
    setExcludedSessionIds((prev) => {
      const next = new Set(prev);
      for (const s of sessions) {
        const k = s.shopId ?? UNASSIGNED_SHOP_KEY;
        if (k === shopKey) next.delete(s.id);
      }
      return next;
    });
  };

  const handleSelectAllShops = () => {
    setSelectedShopKeys(new Set(allShopKeys));
    setExcludedSessionIds(new Set());
  };

  const handleClearAllShops = () => {
    setSelectedShopKeys(new Set());
    setExcludedSessionIds(new Set());
  };

  const toggleSessionId = (sessionId: string) => {
    setExcludedSessionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  };

  const handleExport = async () => {
    if (finalSessions.length === 0) return;
    setExporting(true);
    try {
      const mod = await import("@/lib/export/accountant-xlsx");
      const includedShopIds = new Set(
        finalSessions.map((s) => s.shopId).filter(Boolean)
      );
      const scopedShops = shops.filter((s) => includedShopIds.has(s.id));
      mod.downloadConsolidatedAgencyExcel(
        finalSessions,
        scopedShops,
        brandName,
        {
          reportScopeLabel: reportScopeLabel.trim() || undefined,
        },
        locale
      );
      onClose();
    } finally {
      setExporting(false);
    }
  };

  if (!open || typeof document === "undefined") return null;

  const selectedRealShopCount = shops.filter((s) =>
    selectedShopKeys.has(s.id)
  ).length;
  const isUnassignedSelected =
    hasUnassigned && selectedShopKeys.has(UNASSIGNED_SHOP_KEY);
  const allShopsSelected =
    allShopKeys.length > 0 && selectedShopKeys.size === allShopKeys.length;
  const allMatchingChecked =
    matchingSessions.length > 0 &&
    finalSessions.length === matchingSessions.length;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="agency-export-modal-title"
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/55 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!exporting) onClose();
      }}
    >
      <div
        className="my-auto flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="agency-export-modal-title"
                className="text-sm font-extrabold text-slate-900"
              >
                {isEn
                  ? "Select Shops & Periods for Consolidated Excel (3 Sheets)"
                  : "Chọn Gian hàng & Kỳ xuất Excel Gộp (3 Sheet)"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {isEn
                  ? "Export all shops together or check only a single client's shops to send a clean separate report."
                  : "Chọn toàn bộ hệ thống hoặc chỉ tick đúng các gian hàng của 1 khách hàng để tách file gửi riêng an toàn."}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label={
              isEn
                ? "Close consolidated Excel export dialog"
                : "Đóng hộp thoại xuất Excel gộp"
            }
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {/* Step 1: Select Shops */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                <Store className="h-3.5 w-3.5 text-slate-500" />
                {shops.length > 0 ? (
                  isEn ? (
                    <>
                      1. Select shops to consolidate ({selectedRealShopCount}/
                      {shops.length}
                      {isUnassignedSelected ? " + Unassigned" : ""})
                    </>
                  ) : (
                    <>
                      1. Chọn gian hàng muốn gộp ({selectedRealShopCount}/
                      {shops.length}
                      {isUnassignedSelected ? " + Chưa gắn shop" : ""})
                    </>
                  )
                ) : isEn ? (
                  <>
                    1. Select session group to consolidate (
                    {isUnassignedSelected ? "Unassigned" : "0 selected"})
                  </>
                ) : (
                  <>
                    1. Chọn nhóm kỳ muốn gộp (
                    {isUnassignedSelected ? "Chưa gắn shop" : "0 đã chọn"})
                  </>
                )}
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={handleSelectAllShops}
                  disabled={allShopsSelected}
                  className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-950 disabled:cursor-default disabled:text-slate-400 disabled:no-underline"
                >
                  {isEn ? "Select all" : "Chọn tất cả"}
                </button>
                <span className="text-slate-300">•</span>
                <button
                  type="button"
                  onClick={handleClearAllShops}
                  disabled={selectedShopKeys.size === 0}
                  className="font-semibold text-slate-500 hover:text-slate-900 disabled:cursor-default disabled:opacity-40"
                >
                  {isEn ? "Clear all" : "Bỏ chọn hết"}
                </button>
              </div>
            </div>

            {allShopKeys.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-500">
                {isEn
                  ? "No shops or reconciliation sessions available yet."
                  : "Chưa có gian hàng hoặc kỳ đối soát nào để chọn."}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {shops.map((shop) => {
                  const checked = selectedShopKeys.has(shop.id);
                  const count = countSessionsForShop(shop.id);
                  return (
                    <button
                      key={shop.id}
                      type="button"
                      onClick={() => toggleShopKey(shop.id)}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                        checked
                          ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                          checked
                            ? "border-white bg-white text-slate-900"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                      </span>
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          shop.platform === "shopee"
                            ? "bg-orange-500"
                            : checked
                              ? "bg-slate-300"
                              : "bg-slate-800"
                        }`}
                      />
                      <span>{shop.name}</span>
                      <span
                        className={`text-[10px] ${
                          checked ? "text-slate-300" : "text-slate-400"
                        }`}
                      >
                        ({count} {isEn ? (count === 1 ? "session" : "sessions") : "kỳ"})
                      </span>
                    </button>
                  );
                })}

                {hasUnassigned && (
                  <button
                    type="button"
                    onClick={() => toggleShopKey(UNASSIGNED_SHOP_KEY)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                      selectedShopKeys.has(UNASSIGNED_SHOP_KEY)
                        ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        selectedShopKeys.has(UNASSIGNED_SHOP_KEY)
                          ? "border-white bg-white text-slate-900"
                          : "border-slate-300 bg-white"
                      }`}
                    >
                      {selectedShopKeys.has(UNASSIGNED_SHOP_KEY) && (
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      )}
                    </span>
                    <span>{isEn ? "Unassigned" : "Chưa gắn shop"}</span>
                    <span
                      className={`text-[10px] ${
                        selectedShopKeys.has(UNASSIGNED_SHOP_KEY)
                          ? "text-slate-300"
                          : "text-slate-400"
                      }`}
                    >
                      ({countSessionsForShop(UNASSIGNED_SHOP_KEY)}{" "}
                      {isEn ? "sessions" : "kỳ"})
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Filter by Month */}
          {availableMonths.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-1.5 font-bold text-slate-800">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                {isEn
                  ? "2. Filter by settlement month"
                  : "2. Lọc theo tháng quyết toán"}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter("ALL");
                    setExcludedSessionIds(new Set());
                  }}
                  className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition sm:min-h-0 sm:px-2.5 sm:py-1 ${
                    monthFilter === "ALL"
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {isEn ? "All months" : "Tất cả tháng"}
                </button>
                {availableMonths.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMonthFilter(m);
                      setExcludedSessionIds(new Set());
                    }}
                    className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition sm:min-h-0 sm:px-2.5 sm:py-1 ${
                      monthFilter === m
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {formatMonthLabel(m, locale)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Step 3: Fine-Grained Session Checklist */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                <FileSpreadsheet className="h-3.5 w-3.5 text-slate-500" />
                {isEn
                  ? `3. Sessions included in Excel (${finalSessions.length}/${matchingSessions.length})`
                  : `3. Danh sách kỳ sẽ đưa vào Excel (${finalSessions.length}/${matchingSessions.length} kỳ)`}
              </span>
              {matchingSessions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (allMatchingChecked) {
                      setExcludedSessionIds(
                        new Set(matchingSessions.map((s) => s.id))
                      );
                    } else {
                      setExcludedSessionIds(new Set());
                    }
                  }}
                  className="text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  {allMatchingChecked
                    ? isEn
                      ? "Uncheck all"
                      : "Bỏ tick hết kỳ"
                    : isEn
                      ? "Check all"
                      : "Tick lại tất cả kỳ"}
                </button>
              )}
            </div>

            {matchingSessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-slate-500">
                {isEn
                  ? "No reconciliation sessions match the selected shops & month."
                  : "Không có kỳ đối soát nào khớp với gian hàng & tháng đang chọn."}
              </div>
            ) : (
              <div className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {matchingSessions.map((s) => {
                  const isChecked = !excludedSessionIds.has(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 transition ${
                        isChecked ? "bg-white hover:bg-slate-50" : "bg-slate-50/60 opacity-60 hover:opacity-90"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSessionId(s.id)}
                          className="h-4 w-4 shrink-0 rounded border-slate-300 accent-slate-900"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                s.platform === "shopee"
                                  ? "bg-orange-50 text-orange-700"
                                  : "bg-slate-200 text-slate-800"
                              }`}
                            >
                              {s.platform === "shopee" ? "Shopee" : "TikTok"}
                            </span>
                            <span className="truncate font-bold text-slate-900">
                              {s.fileName}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {s.shopName
                              ? `${s.shopName} • `
                              : isEn
                                ? "Unassigned • "
                                : "Chưa gắn shop • "}
                            {s.periodStart || "N/A"} → {s.periodEnd || "N/A"} •{" "}
                            {formatNumber(s.totalOrders, locale)}{" "}
                            {isEn ? "orders" : "đơn"}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div
                          className={`font-bold ${
                            s.totalNetProfit < 0
                              ? "text-rose-600"
                              : "text-emerald-700"
                          }`}
                        >
                          {formatVnd(s.totalNetProfit, locale)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          GMV {formatVnd(s.totalGmv, locale)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional Report Scope / Client Label */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <label
              htmlFor="agency-export-scope-label"
              className="block text-xs font-bold text-slate-800"
            >
              {isEn
                ? "Client Name / Report Label (Optional)"
                : "Tên khách hàng / Nhãn báo cáo (Tùy chọn)"}
            </label>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {isEn ? (
                <>
                  Printed in Sheet 1 header &amp; the{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                    .xlsx
                  </code>{" "}
                  filename — handy when exporting separately per client.
                </>
              ) : (
                <>
                  In lên dòng tiêu đề Sheet 1 &amp; tên file{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                    .xlsx
                  </code>{" "}
                  — tiện phân biệt khi xuất riêng cho từng khách hàng.
                </>
              )}
            </p>
            <input
              id="agency-export-scope-label"
              type="text"
              maxLength={80}
              value={reportScopeLabel}
              onChange={(e) => setReportScopeLabel(e.target.value)}
              placeholder={
                isEn
                  ? "e.g., Client Minh Anh - Nov 2026"
                  : "VD: Khách hàng Minh Anh - Tháng 11/2026"
              }
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>
        </div>

        {/* Footer Summary + Actions */}
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span>
              {isEn ? "Exporting: " : "Sẽ xuất: "}
              <strong className="text-slate-900">
                {finalSessions.length}{" "}
                {isEn
                  ? finalSessions.length === 1
                    ? "session"
                    : "sessions"
                  : "kỳ"}
              </strong>{" "}
              •{" "}
              <strong className="text-slate-900">
                {summaryStats.shopCount}{" "}
                {isEn
                  ? summaryStats.shopCount === 1
                    ? "shop"
                    : "shops"
                  : "gian hàng"}
              </strong>
              {summaryStats.unassignedSessionCount > 0 && (
                <span className="text-slate-500">
                  {" "}
                  (
                  {isEn
                    ? `${summaryStats.shopCount > 0 ? "+ " : ""}${summaryStats.unassignedSessionCount} unassigned`
                    : summaryStats.shopCount > 0
                      ? `+ ${summaryStats.unassignedSessionCount} kỳ chưa gắn shop`
                      : `${summaryStats.unassignedSessionCount} kỳ chưa gắn shop`}
                  )
                </span>
              )}{" "}
              •{" "}
              <strong className="text-slate-900">
                {formatNumber(summaryStats.totalOrders, locale)}{" "}
                {isEn ? "orders" : "đơn"}
              </strong>
            </span>
            <span className="tabular-nums">
              GMV:{" "}
              <strong className="text-slate-900">
                {formatVnd(summaryStats.totalGmv, locale)}
              </strong>{" "}
              • {isEn ? "Net Profit: " : "Lãi ròng: "}
              <strong
                className={
                  summaryStats.totalProfit >= 0
                    ? "text-emerald-700"
                    : "text-rose-600"
                }
              >
                {formatVnd(summaryStats.totalProfit, locale)}
              </strong>
            </span>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {isEn ? "Close" : "Đóng"}
            </button>
            <button
              type="button"
              disabled={finalSessions.length === 0 || exporting}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting
                ? isEn
                  ? "Generating Excel..."
                  : "Đang tạo file Excel..."
                : isEn
                  ? `Export Consolidated Excel (${finalSessions.length})`
                  : `Xuất Excel Gộp (${finalSessions.length} kỳ)`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
