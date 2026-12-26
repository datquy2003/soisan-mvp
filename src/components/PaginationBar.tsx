"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";
import { formatNumber } from "@/lib/i18n";

interface PaginationBarProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  itemUnit?: string;
  onPageChange: (page: number) => void;
}

export function PaginationBar({
  currentPage,
  totalItems,
  pageSize,
  itemUnit,
  onPageChange,
}: PaginationBarProps) {
  const { locale, t } = useLocale();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, safePage * pageSize);
  const resolvedUnit = itemUnit ?? t.common.itemsUnit;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-5 py-3 text-xs">
      <span className="font-medium text-slate-600 tabular-nums">
        {t.common.showingRange}{" "}
        <strong>
          {startIdx}–{endIdx}
        </strong>{" "}
        {t.common.ofTotal}{" "}
        <strong>{formatNumber(totalItems, locale)}</strong> {resolvedUnit}
      </span>

      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {t.common.prev}
        </button>

        <span className="px-2.5 py-1 font-extrabold text-slate-900 tabular-nums">
          {t.common.pageOf} {safePage} / {totalPages}
        </span>

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {t.common.next}
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
