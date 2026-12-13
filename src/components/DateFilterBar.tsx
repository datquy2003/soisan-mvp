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
  { id: "all", label: "Toàn kỳ" },
  { id: "7d", label: "7 ngày" },
  { id: "15d", label: "15 ngày" },
  { id: "custom", label: "Tùy chọn" },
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
    <div className="mb-4 flex flex-col justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs lg:flex-row lg:items-center">
      {/* Left: Date Anchor Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
          <CalendarRange className="h-3.5 w-3.5 text-slate-400" />
          Lọc theo:
        </span>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setField("settlementDate")}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              filter.field === "settlementDate"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Ngày quyết toán
          </button>
          <button
            type="button"
            onClick={() => setField("orderDate")}
            title="Soi hiệu quả theo ngày đặt đơn (đặc biệt ngày Mega Sale)"
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              filter.field === "orderDate"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Ngày đặt đơn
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
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {filter.preset === "custom" && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5">
            <input
              type="date"
              value={filter.fromDate}
              onChange={(e) =>
                onChange({ ...filter, fromDate: e.target.value })
              }
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 focus:border-slate-900 focus:outline-none"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={filter.toDate}
              onChange={(e) => onChange({ ...filter, toDate: e.target.value })}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 focus:border-slate-900 focus:outline-none"
            />
          </div>
        )}

        {isFiltering && (
          <div className="flex items-center gap-2 border-l border-slate-200 pl-2">
            <span className="text-[11px] font-bold text-slate-700 tabular-nums">
              {filteredCount}/{totalCount} đơn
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
