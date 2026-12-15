"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Layers,
  Loader2,
  Plus,
  Store,
  Trash2,
  X,
} from "lucide-react";
import type { ShopRecord } from "@/lib/db/types";
import type { MultiFileLimits } from "@/lib/payments/vietqr";
import { applySavedShopColumnMap } from "@/lib/parsers/column-mapper-helpers";
import {
  buildMergedSessionFileName,
  checkMultiFileLimit,
  filterSupportedSpreadsheetFiles,
  mergeNormalizedOrderBatches,
  type OrderBatchInput,
} from "@/lib/parsers/multi-file-helpers";
import type { NormalizedOrder, Platform } from "@/lib/reconcile/types";

export interface MultiFileMergePayload {
  orders: NormalizedOrder[];
  platform: Platform;
  shopId: string;
  fileName: string;
  fileNames: string[];
  skippedFiles: Array<{ fileName: string; reason: string }>;
  duplicateRowsSkipped: number;
  totalInputRows: number;
  headers: string[];
  rawRows: Record<string, unknown>[];
}

interface MultiFileWorkbenchProps {
  initialFiles: File[];
  initialPlatform: Platform;
  shops: ShopRecord[];
  initialShopId: string;
  limits: MultiFileLimits;
  unsupportedNotice?: string | null;
  onCancel: () => void;
  onMergeComplete: (payload: MultiFileMergePayload) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export function MultiFileWorkbench({
  initialFiles,
  initialPlatform,
  shops,
  initialShopId,
  limits,
  unsupportedNotice,
  onCancel,
  onMergeComplete,
}: MultiFileWorkbenchProps) {
  const [files, setFiles] = useState<File[]>(() => initialFiles);
  const [selectedShopId, setSelectedShopId] = useState<string>(
    () => initialShopId
  );
  const [platform, setPlatform] = useState<Platform>(() => initialPlatform);
  const [extraNotice, setExtraNotice] = useState<string | null>(
    () => unsupportedNotice ?? null
  );

  // Sequential merge progress state
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [failedDetails, setFailedDetails] = useState<
    Array<{ fileName: string; reason: string }>
  >([]);

  const addMoreRef = useRef<HTMLInputElement | null>(null);

  const selectedShop = useMemo(
    () => shops.find((s) => s.id === selectedShopId) ?? null,
    [shops, selectedShopId]
  );

  const limitCheck = useMemo(
    () => checkMultiFileLimit(files.length, limits.maxMergeFiles),
    [files.length, limits.maxMergeFiles]
  );

  const handleAddFiles = (incoming: File[]) => {
    const { supported, unsupportedNames } =
      filterSupportedSpreadsheetFiles(incoming);
    if (unsupportedNames.length > 0) {
      setExtraNotice(
        `Đã bỏ qua ${unsupportedNames.length} file không hỗ trợ (chỉ nhận .xlsx, .xls, .csv): ${unsupportedNames.slice(0, 3).join(", ")}`
      );
    }
    if (supported.length === 0) return;

    setFiles((prev) => {
      const existingKeys = new Set(
        prev.map((f) => `${f.name}::${f.size}::${f.lastModified}`)
      );
      const uniqueNew = supported.filter(
        (f) => !existingKeys.has(`${f.name}::${f.size}::${f.lastModified}`)
      );
      return [...prev, ...uniqueNew];
    });
    setRunError(null);
    setFailedDetails([]);
  };

  const handleRemoveFile = (index: number) => {
    setFiles((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      if (next.length === 0) {
        onCancel();
      }
      return next;
    });
    setRunError(null);
  };

  const handleRunMerge = async () => {
    if (files.length === 0 || processing) return;

    const targetFiles = files.slice(0, limits.maxMergeFiles);
    setProcessing(true);
    setRunError(null);
    setFailedDetails([]);

    try {
      const commonMod = await import("@/lib/parsers/common");
      const batches: OrderBatchInput[] = [];
      const skippedFiles: Array<{ fileName: string; reason: string }> = [];
      const mergedFileNames: string[] = [];
      let sampleHeaders: string[] = [];
      let sampleRawRows: Record<string, unknown>[] = [];

      for (let i = 0; i < targetFiles.length; i++) {
        const file = targetFiles[i];
        setProgress({
          current: i + 1,
          total: targetFiles.length,
          fileName: file.name,
        });
        // Yield a frame so browser paints progress cleanly and avoids main-thread lockups
        await yieldToMainThread();

        try {
          const buffer = await file.arrayBuffer();
          const parsed = commonMod.parseExcelWorkbook(
            new Uint8Array(buffer),
            file.name,
            platform
          );

          if (parsed.rawRows.length === 0) {
            skippedFiles.push({
              fileName: file.name,
              reason: "File trống hoặc không có dòng dữ liệu đơn hàng.",
            });
            continue;
          }

          if (parsed.detectedPlatform !== platform) {
            const detectedLabel =
              parsed.detectedPlatform === "shopee" ? "Shopee" : "TikTok Shop";
            const targetLabel =
              platform === "shopee" ? "Shopee" : "TikTok Shop";
            skippedFiles.push({
              fileName: file.name,
              reason: `File có cấu trúc giống ${detectedLabel}, khác sàn ${targetLabel} đang chọn.`,
            });
            continue;
          }

          const { mapping: resolvedMapping } = applySavedShopColumnMap(
            parsed.suggestedMapping,
            selectedShop?.customColumnMap,
            parsed.headers
          );

          const missingCols: string[] = [];
          if (!resolvedMapping.orderId) missingCols.push("Mã đơn hàng");
          if (!resolvedMapping.gmv) missingCols.push("Doanh thu (GMV)");
          if (!resolvedMapping.netPayout) missingCols.push("Tiền thực nhận");

          if (missingCols.length > 0) {
            skippedFiles.push({
              fileName: file.name,
              reason: `Thiếu cột bắt buộc: ${missingCols.join(", ")}. Hãy soi lẻ file này để ghép cột thủ công.`,
            });
            continue;
          }

          const orders = commonMod.extractNormalizedOrders(
            parsed.rawRows,
            resolvedMapping,
            platform
          );

          if (orders.length === 0) {
            skippedFiles.push({
              fileName: file.name,
              reason: "Không trích xuất được đơn hàng hợp lệ nào từ file này.",
            });
            continue;
          }

          if (sampleHeaders.length === 0) {
            sampleHeaders = parsed.headers;
            sampleRawRows = parsed.rawRows.slice(0, 5);
          }

          batches.push({ fileName: file.name, orders });
          mergedFileNames.push(file.name);
        } catch (err) {
          skippedFiles.push({
            fileName: file.name,
            reason:
              err instanceof Error
                ? err.message
                : "Định dạng file Excel không hợp lệ.",
          });
        }
      }

      if (batches.length === 0) {
        setRunError(
          "Không có file hợp lệ nào để gộp. Vui lòng kiểm tra lại sàn đã chọn (Shopee / TikTok Shop) hoặc định dạng file bên dưới."
        );
        setFailedDetails(skippedFiles);
        return;
      }

      const merged = mergeNormalizedOrderBatches(batches);
      const mergedName = buildMergedSessionFileName(mergedFileNames, platform);

      onMergeComplete({
        orders: merged.orders,
        platform,
        shopId: selectedShopId,
        fileName: mergedName,
        fileNames: mergedFileNames,
        skippedFiles,
        duplicateRowsSkipped: merged.duplicateRowsSkipped,
        totalInputRows: merged.totalInputRows,
        headers: sampleHeaders,
        rawRows: sampleRawRows,
      });
    } catch (err) {
      setRunError(
        err instanceof Error
          ? err.message
          : "Đã xảy ra lỗi trong quá trình gộp file Excel."
      );
    } finally {
      setProcessing(false);
      setProgress(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
                Gộp nhiều file Excel của cùng 1 gian hàng
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Gộp các file tuần / tháng thành 1 báo cáo tổng (tự lọc trùng mã
                đơn nếu ngày xuất bị gối nhau). Hỗ trợ tối đa{" "}
                <strong className="text-slate-800">
                  {limits.maxMergeFiles} file/lượt
                </strong>
                .
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={processing}
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-slate-900 hover:bg-slate-900 hover:text-white disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại
          </button>
        </div>

        {/* Target Shop & Platform Controls */}
        <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Store className="h-3.5 w-3.5 text-slate-500" />
              Gian hàng đích (tự nạp giá vốn SKU)
            </label>
            <select
              value={selectedShopId}
              disabled={processing}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedShopId(nextId);
                const found = shops.find((s) => s.id === nextId);
                if (found) setPlatform(found.platform);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60"
            >
              <option value="">Dùng chung (Chưa gắn gian hàng)</option>
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.platform === "shopee" ? "Shopee" : "TikTok"}] {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Sàn của bộ file cần gộp
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={processing}
                onClick={() => setPlatform("shopee")}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  platform === "shopee"
                    ? "border-orange-600 bg-orange-600 text-white shadow-2xs"
                    : "border-slate-300 bg-white text-slate-700 hover:border-orange-300"
                }`}
              >
                Shopee VN
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => setPlatform("tiktok")}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  platform === "tiktok"
                    ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                    : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
                }`}
              >
                TikTok Shop VN
              </button>
            </div>
          </div>
        </div>

        {/* Notices */}
        {extraNotice && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            <span>{extraNotice}</span>
            <button
              type="button"
              onClick={() => setExtraNotice(null)}
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
              aria-label="Đóng thông báo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {!limitCheck.withinLimit && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Chế độ gộp cùng 1 shop hỗ trợ tối đa{" "}
              <strong>{limits.maxMergeFiles} file/lượt</strong> (đủ 12
              tháng/năm). Bạn đang chọn <strong>{files.length} file</strong> —
              hãy xóa bớt <strong>{limitCheck.excessCount} file</strong> hoặc hệ
              thống sẽ chỉ gộp{" "}
              <strong>{limits.maxMergeFiles} file đầu tiên</strong>.
            </span>
          </div>
        )}

        {/* File List */}
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800">
              Danh sách file chờ gộp ({limitCheck.allowedCount} /{" "}
              {limits.maxMergeFiles} file sẽ được xử lý)
            </span>
            <div>
              <input
                ref={addMoreRef}
                type="file"
                multiple
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  if (list.length > 0) handleAddFiles(list);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={processing}
                onClick={() => addMoreRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm file Excel
              </button>
            </div>
          </div>

          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
            {files.map((file, idx) => {
              const isBeyondCap = idx >= limits.maxMergeFiles;
              return (
                <div
                  key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                    isBeyondCap ? "bg-slate-50/80 opacity-60" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-extrabold text-slate-700 tabular-nums">
                      {idx + 1}
                    </span>
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <p
                        className="truncate font-semibold text-slate-900"
                        title={file.name}
                      >
                        {file.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatFileSize(file.size)}
                        {isBeyondCap ? " • Vượt giới hạn 12 file (sẽ bỏ qua)" : ""}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => handleRemoveFile(idx)}
                    title="Bỏ file này"
                    aria-label={`Bỏ file ${file.name}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Progress Bar */}
        {processing && progress && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
              <span className="inline-flex items-center gap-2 truncate">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-900" />
                Đang đọc file {progress.current} / {progress.total}:{" "}
                <span className="truncate font-semibold text-slate-600">
                  {progress.fileName}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-slate-700">
                {Math.round((progress.current / progress.total) * 100)}%
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-slate-900 transition-all duration-200"
                style={{
                  width: `${Math.round((progress.current / progress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Run Error & Per-file Details */}
        {runError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
            <p className="font-bold">{runError}</p>
            {failedDetails.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-rose-700">
                {failedDetails.map((item, i) => (
                  <li key={`${item.fileName}-${i}`}>
                    <strong>{item.fileName}:</strong> {item.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>
              Xử lý tuần tự trên trình duyệt — giữ RAM nhẹ, không tải file gốc
              lên máy chủ.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={onCancel}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={processing || limitCheck.allowedCount === 0}
              onClick={() => void handleRunMerge()}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
            >
              {processing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang gộp file...
                </>
              ) : (
                <>
                  <Layers className="h-4 w-4" />
                  Gộp &amp; Soi ngay ({limitCheck.allowedCount} file)
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
