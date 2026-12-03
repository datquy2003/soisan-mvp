"use client";

import React from "react";
import { X, Table2, Check } from "lucide-react";
import {
  FIELD_LABELS,
  type CanonicalField,
  type ColumnMapping,
  type ParsedSheetPreview,
} from "@/lib/reconcile/types";

interface ColumnMapperModalProps {
  preview: ParsedSheetPreview;
  mapping: ColumnMapping;
  onChangeMapping: (next: ColumnMapping) => void;
  onChangeSheet: (sheetName: string) => void;
  onClose: () => void;
}

export function ColumnMapperModal({
  preview,
  mapping,
  onChangeMapping,
  onChangeSheet,
  onClose,
}: ColumnMapperModalProps) {
  const fields = Object.keys(FIELD_LABELS) as CanonicalField[];
  const groups: { key: "basic" | "money" | "fee"; title: string }[] = [
    { key: "basic", title: "1. Thông tin đơn hàng & SKU" },
    { key: "money", title: "2. Doanh thu & Thực nhận" },
    { key: "fee", title: "3. Các loại phí sàn, Affiliate & Thuế" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Table2 className="h-5 w-5 text-slate-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Kiểm tra ánh xạ cột Excel (Column Mapper)
              </h2>
              <p className="text-xs text-slate-500">
                File: <span className="font-medium text-slate-700">{preview.fileName}</span> •
                Tự nhận diện dòng tiêu đề số <strong>{preview.headerRowIndex + 1}</strong> (
                {preview.rawRows.length} dòng dữ liệu)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-6 py-4 space-y-5">
          {preview.allSheetNames.length > 1 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Chọn Sheet dữ liệu trong file Excel
              </label>
              <select
                value={preview.sheetName}
                onChange={(e) => onChangeSheet(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {preview.allSheetNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {groups.map((g) => (
            <div key={g.key}>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                {g.title}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {fields
                  .filter((f) => FIELD_LABELS[f].group === g.key)
                  .map((field) => {
                    const meta = FIELD_LABELS[field];
                    const currentVal = mapping[field] ?? "";
                    const missingRequired = meta.required && !currentVal;
                    return (
                      <div
                        key={field}
                        className={`rounded-xl border p-3 ${
                          missingRequired
                            ? "border-rose-300 bg-rose-50/60"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                          <span>
                            {meta.label}
                            {meta.required && (
                              <span className="ml-1 text-rose-600">*</span>
                            )}
                          </span>
                          {currentVal && (
                            <span className="text-[10px] font-medium text-emerald-600">
                              Đã khớp
                            </span>
                          )}
                        </label>
                        <select
                          value={currentVal}
                          onChange={(e) =>
                            onChangeMapping({
                              ...mapping,
                              [field]: e.target.value || null,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          <option value="">-- Không có / Bỏ qua --</option>
                          {preview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <p className="text-xs text-slate-500">
            Mẹo: Các cột có dấu <span className="text-rose-600">*</span> là bắt buộc để đối soát chính xác.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <Check className="h-4 w-4" />
            Áp dụng &amp; Tính lại
          </button>
        </div>
      </div>
    </div>
  );
}
