"use client";

import React from "react";
import { CalendarRange, RotateCcw } from "lucide-react";
import type { DateFilterConfig, DateFilterField } from "@/lib/reconcile/types";
import { useLocale } from "@/components/LocaleProvider";
import { formatNumber } from "@/lib/i18n";

interface DateFilterBarProps {
  filter: DateFilterConfig;
  onChange: (next: DateFilterConfig) => void;
  filteredCount: number;
  totalCount: number;
}

export function DateFilterBar({
  filter,
  onChange,
  filteredCount,
  totalCount,
}: DateFilterBarProps) {
  const { locale, isEn, t } = useLocale();

  const presets: { id: DateFilterConfig["preset"]; label: string }[] = [
    { id: "all", label: t.reconcile.presetAll },
    { id: "7d", label: t.reconcile.preset7d },
    { id: "15d", label: t.reconcile.preset15d },
    { id: "custom", label: t.reconcile.presetCustom },
  ];

  const setField = (field: DateFilterField) => {
    if (filter.field === field) return;
    onChange({ ...filter, field });
  };

  const setPreset = (preset: DateFilterConfig["preset"]) => {
    if (filter.preset === preset) return;
    onChange({ ...filter, preset });
  };

  const isFiltering = filter.preset !== "all";
  const hasActiveRange =
    filter.preset === "7d" ||
    filter.preset === "15d" ||
    (filter.preset === "custom" && Boolean(filter.fromDate || filter.toDate));

  return (
    <div className="mb-4 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs">
      {/* Top Row: Fixed left-anchored controls so preset buttons NEVER shift sideways on click */}
      <div className="flex min-h-[30px] flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* Date Anchor Switcher */}
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <CalendarRange className="h-3.5 w-3.5 text-slate-400" />
              {t.reconcile.dateFieldLabel}
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setField("settlementDate")}
                className={`min-h-[38px] rounded-md px-2.5 py-1.5 text-[11px] font-semibold select-none sm:min-h-0 sm:py-1 ${
                  filter.field === "settlementDate"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.reconcile.settlementDate}
              </button>
              <button
                type="button"
                onClick={() => setField("orderDate")}
                title={
                  isEn
                    ? "Analyze performance by order placement date (great for Mega Sale days)"
                    : "Soi hiệu quả theo ngày đặt đơn (đặc biệt ngày Mega Sale)"
                }
                className={`min-h-[38px] rounded-md px-2.5 py-1.5 text-[11px] font-semibold select-none sm:min-h-0 sm:py-1 ${
                  filter.field === "orderDate"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.reconcile.orderDate}
              </button>
            </div>
          </div>

          <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />

          {/* Quick Presets (Left-anchored in a segmented track — 0px horizontal shift on click!) */}
          <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
            {presets.map((p) => {
              const active = filter.preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`min-h-[38px] rounded-md px-2.5 py-1.5 text-[11px] font-semibold select-none sm:min-h-0 sm:py-1 ${
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Always-present stable counter + subtle reset button */}
        <div className="flex items-center gap-2.5">
          <span
            className={`text-[11px] tabular-nums ${
              hasActiveRange
                ? "font-bold text-slate-900"
                : "font-medium text-slate-500"
            }`}
          >
            {formatNumber(filteredCount, locale)}/
            {formatNumber(totalCount, locale)} {t.common.ordersUnit}
          </span>

          {isFiltering && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...filter,
                  preset: "all",
                  fromDate: "",
                  toDate: "",
                })
              }
              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 sm:min-h-0 sm:px-2 sm:py-0.5"
            >
              <RotateCcw className="h-3 w-3" />
              {isEn ? "Clear" : "Bỏ lọc"}
            </button>
          )}
        </div>
      </div>

      {/* Dedicated Sub-Row for Custom Date Picker */}
      {filter.preset === "custom" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
          <span className="text-[11px] font-semibold text-slate-500">
            {isEn ? "Date range:" : "Khoảng ngày:"}
          </span>
          <input
            type="date"
            aria-label={t.reconcile.fromDate}
            value={filter.fromDate}
            onChange={(e) =>
              onChange({ ...filter, fromDate: e.target.value })
            }
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
          <span className="text-slate-400">→</span>
          <input
            type="date"
            aria-label={t.reconcile.toDate}
            value={filter.toDate}
            onChange={(e) => onChange({ ...filter, toDate: e.target.value })}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
          {(filter.fromDate || filter.toDate) && (
            <button
              type="button"
              onClick={() =>
                onChange({ ...filter, fromDate: "", toDate: "" })
              }
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-900"
            >
              {isEn ? "Clear dates" : "Xóa ngày"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
