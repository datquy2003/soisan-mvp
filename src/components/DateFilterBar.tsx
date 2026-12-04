"use client";

import React from "react";
import { CalendarRange, RotateCcw } from "lucide-react";
import type { DateFilterConfig, DateFilterField } from "@/lib/reconcile/types";

interface DateFilterBarProps {
  filter: DateFilterConfig;
  onChange: (next: DateFilterConfig) => void;
  filteredCount: number;
  totalCount: number;
}

const PRESETS: { id: DateFilterConfig["preset"]; label: string }[] = [
  { id: "all", label: "Toàn bộ kỳ" },
  { id: "7d", label: "7 ngày cuối" },
  { id: "15d", label: "15 ngày cuối" },
  { id: "custom", label: "Tùy chọn ngày" },
];

export function DateFilterBar({
  filter,
  onChange,
  filteredCount,
  totalCount,
}: DateFilterBarProps) {
  const setField = (field: DateFilterField) => {
    onChange({ ...filter, field });
  };

  const setPreset = (preset: DateFilterConfig["preset"]) => {
    onChange({ ...filter, preset });
  };

  const isFiltering = filter.preset !== "all";

  return (
    <div className="mb-5 flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-xs lg:flex-row lg:items-center">
      {/* Left: Date Anchor Switcher (Settlement Date vs Order Creation Date) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
          <CalendarRange className="h-4 w-4 text-slate-400" />
          <span>Mốc thời gian:</span>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setField("settlementDate")}
            className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
              filter.field === "settlementDate"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Theo Ngày quyết toán
          </button>
          <button
            type="button"
            onClick={() => setField("orderDate")}
            className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
              filter.field === "orderDate"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Theo Ngày đặt đơn (Soi ngày Sale)
          </button>
        </div>
      </div>

      {/* Right: Quick Presets + Custom Range */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {PRESETS.map((p) => {
            const active = filter.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {filter.preset === "custom" && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
            <input
              type="date"
              value={filter.fromDate}
              onChange={(e) =>
                onChange({ ...filter, fromDate: e.target.value })
              }
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 focus:border-slate-900 focus:outline-none"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={filter.toDate}
              onChange={(e) => onChange({ ...filter, toDate: e.target.value })}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 focus:border-slate-900 focus:outline-none"
            />
          </div>
        )}

        {isFiltering && (
          <div className="flex items-center gap-2 pl-1">
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums">
              {filteredCount} / {totalCount} giao dịch
            </span>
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
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" />
              Bỏ lọc
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
