"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Table2,
  Check,
  AlertTriangle,
  RotateCcw,
  ChevronDown,
  ArrowLeft,
  ArrowRight,
  Clock,
  CheckCircle2,
  Bookmark,
  Info,
} from "lucide-react";
import {
  FIELD_LABELS,
  getFieldLabel,
  type CanonicalField,
  type ColumnMapping,
  type ParsedSheetPreview,
} from "@/lib/reconcile/types";
import { useLocale } from "@/components/LocaleProvider";
import { formatNumber } from "@/lib/i18n";
import {
  ADVANCED_MAPPER_FIELDS,
  CORE_OPTIONAL_MAPPER_FIELDS,
  countTranslatedEnglishHeaders,
  extractColumnSampleValues,
  findDuplicateMappedColumns,
  formatExcelHeaderOptionLabel,
  getMapperSummary,
  looksLikeOrderListReport,
  REQUIRED_MAPPER_FIELDS,
} from "@/lib/parsers/column-mapper-helpers";

interface ColumnMapperModalProps {
  preview: ParsedSheetPreview;
  mapping: ColumnMapping;
  /** Committed only when user clicks "Áp dụng & Tính lại" with a valid, duplicate-free mapping. */
  onApplyMapping: (next: ColumnMapping) => void;
  onChangeSheet: (sheetName: string) => void;
  onChooseAnotherFile: () => void;
  onMoveToOrderReport?: () => void;
  /** True when newly uploaded file has not yet passed valid mapping (blocks backdrop dismissal to 0₫ screen). */
  mustResolveBeforeClosing?: boolean;
  selectedShopName?: string | null;
  onSaveShopTemplate?: (mapping: ColumnMapping) => Promise<void>;
  onClose: () => void;
}

export function ColumnMapperModal({
  preview,
  mapping,
  onApplyMapping,
  onChangeSheet,
  onChooseAnotherFile,
  onMoveToOrderReport,
  mustResolveBeforeClosing = false,
  selectedShopName,
  onSaveShopTemplate,
  onClose,
}: ColumnMapperModalProps) {
  const { locale, isEn, t } = useLocale();
  // Keep edits in local draft state so invalid/duplicate tweaks NEVER corrupt the report behind the modal
  const [draftMapping, setDraftMapping] = useState<ColumnMapping>(
    () => mapping
  );

  useEffect(() => {
    setDraftMapping(mapping);
  }, [mapping, preview.fileName, preview.sheetName]);

  const sampleValuesByHeader = useMemo(
    () => extractColumnSampleValues(preview.rawRows, preview.headers, 2),
    [preview.rawRows, preview.headers]
  );

  const duplicatesByHeader = useMemo(
    () => findDuplicateMappedColumns(draftMapping),
    [draftMapping]
  );

  const summary = useMemo(() => getMapperSummary(draftMapping), [draftMapping]);
  const isLikelyOrderList = useMemo(
    () => looksLikeOrderListReport(draftMapping),
    [draftMapping]
  );

  const translatedEnglishHeaderCount = useMemo(
    () => countTranslatedEnglishHeaders(preview.headers),
    [preview.headers]
  );

  const advancedMatchedCount = useMemo(
    () => ADVANCED_MAPPER_FIELDS.filter((f) => Boolean(draftMapping[f])).length,
    [draftMapping]
  );

  const hasAdvancedDuplicate = useMemo(
    () =>
      ADVANCED_MAPPER_FIELDS.some((f) => {
        const h = draftMapping[f];
        return Boolean(h && duplicatesByHeader[h]);
      }),
    [draftMapping, duplicatesByHeader]
  );

  const [showAdvanced, setShowAdvanced] = useState<boolean>(
    () => advancedMatchedCount > 0 || hasAdvancedDuplicate
  );
  const [saveAsShopTemplate, setSaveAsShopTemplate] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (hasAdvancedDuplicate) {
      setShowAdvanced(true);
    }
  }, [hasAdvancedDuplicate]);

  const handleDismiss = () => {
    if (savingTemplate) return;
    if (mustResolveBeforeClosing) {
      // Reject unvalidated file cleanly and return to UploadPanel (never leak into a 0₫ screen!)
      onChooseAnotherFile();
    } else {
      // Discard unsaved draft edits and keep the already-valid report untouched
      onClose();
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingTemplate) {
        if (mustResolveBeforeClosing) {
          onChooseAnotherFile();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onChooseAnotherFile, mustResolveBeforeClosing, savingTemplate]);

  const handleApply = async () => {
    if (!summary.isValid) return;
    setSaveError(null);
    if (saveAsShopTemplate && onSaveShopTemplate) {
      setSavingTemplate(true);
      try {
        await onSaveShopTemplate(draftMapping);
      } catch (err) {
        setSaveError(
          err instanceof Error
            ? err.message
            : isEn
              ? "Could not save column mapping template for this shop."
              : "Không thể lưu mẫu ghép cột cho gian hàng."
        );
        setSavingTemplate(false);
        return;
      } finally {
        setSavingTemplate(false);
      }
    }
    onApplyMapping(draftMapping);
    onClose();
  };

  const renderFieldCard = (field: CanonicalField) => {
    const meta = FIELD_LABELS[field];
    const fieldLabel = getFieldLabel(field, locale);
    const currentVal = draftMapping[field] ?? "";
    const missingRequired = Boolean(meta.required && !currentVal);
    const dupFields = currentVal ? duplicatesByHeader[currentVal] : undefined;
    const otherDupLabels = dupFields
      ? dupFields
          .filter((f) => f !== field)
          .map((f) => getFieldLabel(f, locale))
      : [];
    const isDuplicate = otherDupLabels.length > 0;
    const samples = currentVal ? (sampleValuesByHeader[currentVal] ?? []) : [];

    const cardCls = missingRequired
      ? "border-rose-300 bg-rose-50/60"
      : isDuplicate
        ? "border-amber-300 bg-amber-50/60"
        : "border-slate-200 bg-white";

    return (
      <div
        key={field}
        className={`min-w-0 overflow-hidden rounded-xl border p-3 ${cardCls}`}
      >
        <label
          htmlFor={`mapper-field-${field}`}
          className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700"
        >
          <span className="inline-flex min-w-0 items-center gap-0.5">
            <span className="truncate">{fieldLabel}</span>
            {meta.required && (
              <span className="shrink-0 text-rose-600">*</span>
            )}
          </span>
          {isDuplicate ? (
            <span className="shrink-0 text-[10px] font-bold text-amber-700">
              {t.mapper.duplicateBadge}
            </span>
          ) : currentVal ? (
            <span className="shrink-0 text-[10px] font-semibold text-emerald-600">
              {t.mapper.matched}
            </span>
          ) : null}
        </label>

        <select
          id={`mapper-field-${field}`}
          value={currentVal}
          onChange={(e) =>
            setDraftMapping((prev) => ({
              ...prev,
              [field]: e.target.value || null,
            }))
          }
          className="w-full min-w-0 max-w-full truncate rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
        >
          <option value="">{t.mapper.noneOption}</option>
          {preview.headers.map((h) => (
            <option key={h} value={h}>
              {formatExcelHeaderOptionLabel(h, locale)}
            </option>
          ))}
        </select>

        {isDuplicate && (
          <p className="mt-1.5 text-[11px] font-semibold text-amber-800">
            {isEn
              ? `Already mapped to: ${otherDupLabels.join(", ")}`
              : `Cột này đang bị chọn trùng với: ${otherDupLabels.join(", ")}`}
          </p>
        )}

        {currentVal && !isDuplicate && (
          <p className="mt-1.5 truncate text-[11px] text-slate-500">
            {samples.length > 0 ? (
              <>
                {t.mapper.samplePrefix}{" "}
                <span className="font-mono font-medium text-slate-700">
                  {samples.map((s) => `"${s}"`).join(", ")}
                </span>
              </>
            ) : (
              <span className="text-slate-400">
                {isEn
                  ? "This column is empty in the first 25 rows"
                  : "Cột này đang trống trong 25 dòng đầu"}
              </span>
            )}
          </p>
        )}
      </div>
    );
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="column-mapper-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/55 p-3 sm:p-4"
      onClick={() => {
        if (!savingTemplate && !mustResolveBeforeClosing) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Table2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="column-mapper-title"
                  className="text-sm font-extrabold text-slate-900 sm:text-base"
                >
                  {t.mapper.title}
                </h2>
                {!summary.hasRequiredFields ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                    <AlertTriangle className="h-3 w-3" />
                    {isEn
                      ? `Missing ${summary.missingRequiredFields.length}/3 required`
                      : `Thiếu ${summary.missingRequiredFields.length}/3 cột bắt buộc`}
                  </span>
                ) : summary.hasDuplicates ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    <AlertTriangle className="h-3 w-3" />
                    {isEn
                      ? `${summary.duplicateColumnCount} duplicate column(s)`
                      : `Trùng ${summary.duplicateColumnCount} cột Excel`}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" />
                    {t.mapper.validBadge} {summary.matchedCount}/
                    {summary.totalCount} {isEn ? "cols" : "cột"}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                File:{" "}
                <span className="font-semibold text-slate-700">
                  {preview.fileName}
                </span>{" "}
                • {t.mapper.rowHeaderPrefix}{" "}
                <strong>{preview.headerRowIndex + 1}</strong> (
                {formatNumber(preview.rawRows.length, locale)}{" "}
                {t.mapper.dataRowsUnit})
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDraftMapping(preview.suggestedMapping)}
              title={
                isEn
                  ? "Restore automatic column detection"
                  : "Khôi phục tự động nhận diện cột mặc định"
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">{t.mapper.autoRemap}</span>
            </button>
            <button
              type="button"
              disabled={savingTemplate}
              onClick={handleDismiss}
              title={
                mustResolveBeforeClosing
                  ? isEn
                    ? "Cancel this file and choose another"
                    : "Hủy file này và quay lại chọn file khác"
                  : isEn
                    ? "Close (keep current mapping)"
                    : "Đóng (giữ nguyên cấu hình cũ)"
              }
              aria-label={
                isEn ? "Close column mapper" : "Đóng chọn cột Excel"
              }
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-5">
          {/* Smart Wrong-File / Order-List Redirect / Missing Required Columns Alert */}
          {!summary.hasRequiredFields && isLikelyOrderList ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-4 text-xs text-indigo-950">
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <div className="space-y-2">
                  <div className="font-extrabold text-indigo-950">
                    {isEn
                      ? "It looks like you uploaded an Order List report instead of a Settlement report!"
                      : "Có vẻ bạn vừa tải nhầm File Danh sách Đơn hàng (Quản lý đơn hàng)!"}
                  </div>
                  <p className="leading-relaxed text-indigo-900">
                    {isEn ? (
                      <>
                        This file has <strong>Completed Time</strong> &amp;{" "}
                        <strong>Order Status</strong> but{" "}
                        <strong>no platform fees or Net Payout</strong>. Attach
                        it to the optional{" "}
                        <strong>Order Report (&gt;15-day held payouts)</strong>{" "}
                        slot — the primary dropzone expects the{" "}
                        <strong>Revenue / Settlement report</strong> from{" "}
                        <em>Finance</em>.
                      </>
                    ) : (
                      <>
                        File này có cột{" "}
                        <strong>Thời gian hoàn thành đơn hàng</strong> &amp;{" "}
                        <strong>Trạng thái đơn</strong> nhưng{" "}
                        <strong>
                          không có phí sàn và Tiền thực nhận về ví
                        </strong>
                        . File này dùng để đính kèm vào ô{" "}
                        <strong>
                          File Đơn hàng (Bắt đơn giam tiền &gt;15 ngày)
                        </strong>{" "}
                        — còn khung chính cần{" "}
                        <strong>File Doanh thu / Quyết toán</strong> xuất từ mục{" "}
                        <em>Tài chính</em> của sàn.
                      </>
                    )}
                  </p>
                  {onMoveToOrderReport && (
                    <button
                      type="button"
                      onClick={onMoveToOrderReport}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
                    >
                      {isEn
                        ? "Move to Order Report slot (Catch >15d held payouts)"
                        : "Chuyển file này sang ô File Đơn hàng (Bắt đơn giam >15 ngày)"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : !summary.hasRequiredFields ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div className="space-y-1">
                  <div className="font-extrabold text-rose-950">
                    {isEn
                      ? "Missing required columns: "
                      : "Chưa nhận diện đủ 3 cột bắt buộc: "}
                    {summary.missingRequiredFields
                      .map((f) => getFieldLabel(f, locale))
                      .join(", ")}
                  </div>
                  <p className="leading-relaxed text-rose-800">
                    {isEn ? (
                      <>
                        You may have selected the wrong <strong>Sheet</strong>{" "}
                        or uploaded a non-order report (e.g., summary or SKU
                        COGS file). Try switching sheets below, manually pick
                        the 3 red fields, or click{" "}
                        <strong>Pick another file</strong> to upload a Shopee or
                        TikTok Shop Settlement report.
                      </>
                    ) : (
                      <>
                        Có thể bạn đang chọn nhầm <strong>Sheet</strong> hoặc
                        tải nhầm file không chứa danh sách đơn hàng (VD: file
                        Báo cáo tổng hợp, file Giá vốn SKU). Hãy thử chuyển
                        Sheet khác bên dưới, tự chọn tay 3 cột đỏ, hoặc bấm{" "}
                        <strong>Chọn file khác</strong> để tải đúng file Doanh
                        thu / Quyết toán xuất từ Shopee hoặc TikTok Shop.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Duplicate Column Global Warning */}
          {summary.duplicateColumnCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {isEn ? (
                  <>
                    Detected{" "}
                    <strong>
                      {summary.duplicateColumnCount} Excel column(s)
                    </strong>{" "}
                    mapped to multiple fields — review the highlighted amber
                    fields below to avoid double-counting fees or revenue.
                  </>
                ) : (
                  <>
                    Phát hiện{" "}
                    <strong>{summary.duplicateColumnCount} cột Excel</strong>{" "}
                    đang bị gắn trùng cho nhiều mục cùng lúc — hãy kiểm tra lại
                    các ô viền vàng bên dưới để tránh tính trùng phí hoặc doanh
                    thu.
                  </>
                )}
              </span>
            </div>
          )}

          {/* Sheet Switcher */}
          {preview.allSheetNames.length > 1 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
              <label
                htmlFor="mapper-sheet-select"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                {isEn
                  ? `Select Sheet containing order rows (${preview.allSheetNames.length} sheets in workbook)`
                  : `Chọn Sheet chứa danh sách đơn hàng (${preview.allSheetNames.length} sheet trong file)`}
              </label>
              <select
                id="mapper-sheet-select"
                value={preview.sheetName}
                onChange={(e) => onChangeSheet(e.target.value)}
                className="w-full min-w-0 max-w-full truncate rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {preview.allSheetNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Helpful Vietnamese translation note ONLY in Vietnamese UI when file uses English headers */}
          {!isEn && translatedEnglishHeaderCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-xs text-sky-950">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
              <span className="leading-relaxed">
                File Excel gốc từ sàn đang dùng tiêu đề cột tiếng Anh ({translatedEnglishHeaderCount} cột). SoiSàn đã chú thích sẵn <strong>tiếng Việt ở đầu mỗi lựa chọn</strong> — tên cột gốc trong file nằm trong ngoặc để bạn dễ đối chiếu.
              </span>
            </div>
          )}

          {/* Section 1: 3 Required Columns First */}
          <div>
            <h3 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
              {t.mapper.requiredSection}
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              {REQUIRED_MAPPER_FIELDS.map(renderFieldCard)}
            </div>
          </div>

          {/* Section 2: Core Info & Main Fees */}
          <div>
            <h3 className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              {t.mapper.coreSection}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {CORE_OPTIONAL_MAPPER_FIELDS.map(renderFieldCard)}
            </div>
          </div>

          {/* Section 3: Collapsible Advanced Optional Columns */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs font-bold text-slate-700 hover:text-slate-950"
            >
              <span>
                {isEn
                  ? "3. Advanced / optional columns (Coin Cashback, Return Fee, Platform Subsidy, Infra Fee)"
                  : "3. Cột nâng cao / tùy chọn (Hoàn xu, Phí hoàn hàng, Sàn trợ giá, Phí hạ tầng)"}
                <span className="ml-2 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                  {isEn ? "Matched" : "Khớp"} {advancedMatchedCount}/
                  {ADVANCED_MAPPER_FIELDS.length}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                  showAdvanced ? "rotate-180" : ""
                }`}
              />
            </button>

            {showAdvanced && (
              <div className="grid gap-3 border-t border-slate-200/80 p-3.5 sm:grid-cols-2">
                {ADVANCED_MAPPER_FIELDS.map(renderFieldCard)}
              </div>
            )}
          </div>

          {/* Optional: Save custom mapping template for selected shop */}
          {selectedShopName && onSaveShopTemplate && summary.isValid && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 hover:bg-slate-100/70">
              <input
                type="checkbox"
                checked={saveAsShopTemplate}
                onChange={(e) => setSaveAsShopTemplate(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900"
              />
              <Bookmark className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                {isEn ? (
                  <>
                    Remember this column mapping for{" "}
                    <strong className="text-slate-900">
                      {selectedShopName}
                    </strong>{" "}
                    (auto-applied on future uploads)
                  </>
                ) : (
                  <>
                    Nhớ mẫu ghép cột này cho gian hàng{" "}
                    <strong className="text-slate-900">
                      {selectedShopName}
                    </strong>{" "}
                    (lần sau tải file sẽ tự động khớp sẵn)
                  </>
                )}
              </span>
            </label>
          )}

          {saveError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {saveError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            disabled={savingTemplate}
            onClick={onChooseAnotherFile}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.mapper.chooseAnotherFile}
          </button>

          <div className="flex items-center gap-2.5">
            {!summary.hasRequiredFields ? (
              <span className="hidden text-[11px] font-semibold text-rose-600 sm:inline">
                {isEn
                  ? "Select all 3 required (*) columns to continue"
                  : "Cần chọn đủ 3 cột (*) để tiếp tục"}
              </span>
            ) : summary.hasDuplicates ? (
              <span className="hidden text-[11px] font-semibold text-amber-700 sm:inline">
                {isEn
                  ? `Resolve ${summary.duplicateColumnCount} duplicate column(s) to continue`
                  : `Cần bỏ chọn trùng (${summary.duplicateColumnCount} cột) để tiếp tục`}
              </span>
            ) : null}
            <button
              type="button"
              disabled={!summary.isValid || savingTemplate}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Check className="h-4 w-4" />
              {savingTemplate
                ? isEn
                  ? "Saving template..."
                  : "Đang lưu mẫu..."
                : t.mapper.applyAndRecalc}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
