"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  FolderKanban,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Store,
  Trash2,
  X,
} from "lucide-react";
import type { ShopRecord } from "@/lib/db/types";
import type { MultiFileLimits } from "@/lib/payments/vietqr";
import { applySavedShopColumnMap } from "@/lib/parsers/column-mapper-helpers";
import {
  type BatchQueueItem,
  inspectBatchFile,
  processSingleBatchItem,
} from "@/lib/parsers/batch-runner";
import {
  buildMergedSessionFileName,
  checkMultiFileLimit,
  filterSupportedSpreadsheetFiles,
  inferPlatformFromFileName,
  mergeNormalizedOrderBatches,
  suggestShopForFileName,
  type OrderBatchInput,
} from "@/lib/parsers/multi-file-helpers";
import { formatVnd } from "@/lib/reconcile/engine";
import type { NormalizedOrder, Platform } from "@/lib/reconcile/types";
import type { MultiFileGuardState } from "@/lib/navigation/unsaved-guard";
import { SPREADSHEET_FILE_ACCEPT } from "@/lib/files/mobile-file-io";
import { ShopSelectorDropdown } from "@/components/ShopSelectorDropdown";
import { useLocale } from "@/components/LocaleProvider";
import { formatNumber } from "@/lib/i18n/format";

export type MultiFileMode = "merge" | "batch";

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
  isProTier?: boolean;
  unsupportedNotice?: string | null;
  onCancel: () => void;
  onMergeComplete: (payload: MultiFileMergePayload) => void;
  onOpenSingleFile?: (file: File, platform: Platform, shopId: string) => void;
  onGuardStateChange?: (state: MultiFileGuardState | null) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function makeFileKey(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

function buildBatchQueueItem(
  file: File,
  id: string,
  shops: readonly ShopRecord[],
  fallbackPlatform: Platform
): BatchQueueItem {
  const hintPlatform = inferPlatformFromFileName(file.name, fallbackPlatform);
  const suggested = suggestShopForFileName(file.name, hintPlatform, shops);
  return {
    id,
    file,
    detectedPlatform: hintPlatform,
    platform: suggested ? suggested.platform : hintPlatform,
    shopId: suggested?.id ?? "",
    autoMatchedShop: Boolean(suggested),
    rowCount: null,
    status: "pending",
  };
}

export function MultiFileWorkbench({
  initialFiles,
  initialPlatform,
  shops,
  initialShopId,
  limits,
  isProTier = false,
  unsupportedNotice,
  onCancel,
  onMergeComplete,
  onOpenSingleFile,
  onGuardStateChange,
}: MultiFileWorkbenchProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const canUseBatch = limits.maxBatchFiles > 1;
  // Smart default: if user already picked 1 shop -> Merge; if user has >=2 shops & didn't pick 1 shop -> Batch
  const [mode, setMode] = useState<MultiFileMode>(() =>
    canUseBatch && !initialShopId && shops.length >= 2 ? "batch" : "merge"
  );

  // Shared file list (kept in sync across both modes until batch completes)
  const [files, setFiles] = useState<File[]>(() => initialFiles);
  const [extraNotice, setExtraNotice] = useState<string | null>(
    () => unsupportedNotice ?? null
  );

  // ---- Mode 1: Merge Same-Shop state ----
  const [selectedShopId, setSelectedShopId] = useState<string>(
    () => initialShopId
  );
  const [platform, setPlatform] = useState<Platform>(() => initialPlatform);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [mergeFailedDetails, setMergeFailedDetails] = useState<
    Array<{ fileName: string; reason: string }>
  >([]);

  // ---- Mode 2: Multi-Shop Batch Queue state ----
  const [batchItems, setBatchItems] = useState<BatchQueueItem[]>(() =>
    initialFiles.map((file, idx) =>
      buildBatchQueueItem(
        file,
        `${makeFileKey(file)}::${idx}`,
        shops,
        initialPlatform
      )
    )
  );
  const inspectedKeysRef = useRef<Set<string>>(new Set());
  const manualShopOverrideIdsRef = useRef<Set<string>>(new Set());
  const activeInspectRunRef = useRef<symbol | null>(null);
  const runAbortRef = useRef(false);
  const onGuardStateChangeRef = useRef(onGuardStateChange);
  onGuardStateChangeRef.current = onGuardStateChange;
  const batchItemsRef = useRef<BatchQueueItem[]>(batchItems);
  batchItemsRef.current = batchItems;
  const shopsRef = useRef<readonly ShopRecord[]>(shops);
  shopsRef.current = shops;
  const modeRef = useRef<MultiFileMode>(mode);
  modeRef.current = mode;

  const [inspectingBatch, setInspectingBatch] = useState(false);
  const [inspectProgress, setInspectProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  // Shared processing progress state
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);

  const addMoreRef = useRef<HTMLInputElement | null>(null);

  const selectedShop = useMemo(
    () => shops.find((s) => s.id === selectedShopId) ?? null,
    [shops, selectedShopId]
  );

  const mergeLimitCheck = useMemo(
    () => checkMultiFileLimit(files.length, limits.maxMergeFiles),
    [files.length, limits.maxMergeFiles]
  );

  const batchLimitCheck = useMemo(
    () => checkMultiFileLimit(batchItems.length, limits.maxBatchFiles),
    [batchItems.length, limits.maxBatchFiles]
  );

  // Cancel any active inspection/run loop only when component unmounts
  useEffect(() => {
    runAbortRef.current = false;
    return () => {
      runAbortRef.current = true;
      activeInspectRunRef.current = null;
      onGuardStateChangeRef.current?.(null);
    };
  }, []);

  // Re-apply filename auto-match when shops finish loading asynchronously after mount
  useEffect(() => {
    if (shops.length === 0) return;
    setBatchItems((prev) => {
      let changed = false;
      const next = prev.map((row) => {
        if (
          row.status !== "pending" ||
          row.shopId ||
          manualShopOverrideIdsRef.current.has(row.id)
        ) {
          return row;
        }
        const suggested = suggestShopForFileName(
          row.file.name,
          row.detectedPlatform,
          shops
        );
        if (!suggested) return row;
        changed = true;
        return {
          ...row,
          platform: suggested.platform,
          shopId: suggested.id,
          autoMatchedShop: true,
        };
      });
      return changed ? next : prev;
    });
  }, [shops]);

  const uninspectedPendingCount = batchItems.filter(
    (item) => item.status === "pending" && !inspectedKeysRef.current.has(item.id)
  ).length;

  // Auto-inspect uninspected files sequentially without self-cancelling on setBatchItems
  useEffect(() => {
    if (mode !== "batch" || !canUseBatch || uninspectedPendingCount === 0) {
      return;
    }
    if (activeInspectRunRef.current !== null) {
      return;
    }

    const runToken = Symbol("batch-inspect");
    activeInspectRunRef.current = runToken;
    setInspectingBatch(true);

    void (async () => {
      let completedCount = 0;
      try {
        while (
          activeInspectRunRef.current === runToken &&
          modeRef.current === "batch"
        ) {
          const remaining = batchItemsRef.current.filter(
            (item) =>
              item.status === "pending" && !inspectedKeysRef.current.has(item.id)
          );
          if (remaining.length === 0) break;

          const target = remaining[0];
          completedCount += 1;
          setInspectProgress({
            current: completedCount,
            total: completedCount - 1 + remaining.length,
          });

          await yieldToMainThread();
          if (activeInspectRunRef.current !== runToken) return;

          const info = await inspectBatchFile(
            target.file,
            shopsRef.current,
            initialPlatform,
            locale
          );
          if (activeInspectRunRef.current !== runToken) return;

          inspectedKeysRef.current.add(target.id);

          setBatchItems((prev) =>
            prev.map((row) => {
              if (row.id !== target.id || row.status !== "pending") return row;
              const hasManualShop = manualShopOverrideIdsRef.current.has(row.id);
              const currentShops = shopsRef.current;
              const resolvedShopId = hasManualShop
                ? row.shopId
                : row.shopId || info.suggestedShopId;
              const matchedShop = currentShops.find(
                (s) => s.id === resolvedShopId
              );
              const autoMatched = hasManualShop
                ? false
                : row.shopId
                  ? row.autoMatchedShop
                  : info.autoMatchedShop;
              return {
                ...row,
                detectedPlatform: info.detectedPlatform,
                platform: matchedShop
                  ? matchedShop.platform
                  : hasManualShop
                    ? row.platform
                    : info.detectedPlatform,
                shopId: resolvedShopId,
                autoMatchedShop: autoMatched,
                rowCount: info.rowCount,
                error: info.inspectError,
              };
            })
          );
        }
      } finally {
        if (activeInspectRunRef.current === runToken) {
          activeInspectRunRef.current = null;
          setInspectingBatch(false);
          setInspectProgress(null);
        }
      }
    })();
  }, [mode, canUseBatch, uninspectedPendingCount, initialPlatform]);

  const handleAddFiles = (incoming: File[]) => {
    const { supported, unsupportedNames } =
      filterSupportedSpreadsheetFiles(incoming);
    if (unsupportedNames.length > 0) {
      setExtraNotice(
        isEn
          ? `Skipped ${unsupportedNames.length} unsupported file(s) (only .xlsx, .xls, .csv are supported): ${unsupportedNames.slice(0, 3).join(", ")}`
          : `Đã bỏ qua ${unsupportedNames.length} file không hỗ trợ (chỉ nhận .xlsx, .xls, .csv): ${unsupportedNames.slice(0, 3).join(", ")}`
      );
    }
    if (supported.length === 0) return;

    const existingKeys = new Set(files.map(makeFileKey));
    const uniqueNew = supported.filter((f) => !existingKeys.has(makeFileKey(f)));
    if (uniqueNew.length === 0) return;

    setFiles((prev) => [...prev, ...uniqueNew]);
    setBatchItems((prev) => [
      ...prev,
      ...uniqueNew.map((file, idx) =>
        buildBatchQueueItem(
          file,
          `${makeFileKey(file)}::${Date.now()}_${idx}`,
          shops,
          initialPlatform
        )
      ),
    ]);
    setMergeError(null);
    setMergeFailedDetails([]);
  };

  const handleRemoveFileAt = (index: number) => {
    const removed = files[index];
    const removedKey = removed ? makeFileKey(removed) : null;
    const nextFiles = files.filter((_, idx) => idx !== index);
    if (nextFiles.length === 0) {
      onCancel();
      return;
    }
    setFiles(nextFiles);
    if (removedKey) {
      setBatchItems((prev) => {
        for (const item of prev) {
          if (makeFileKey(item.file) === removedKey) {
            inspectedKeysRef.current.delete(item.id);
            manualShopOverrideIdsRef.current.delete(item.id);
          }
        }
        return prev.filter((item) => makeFileKey(item.file) !== removedKey);
      });
    }
    setMergeError(null);
  };

  const handleRemoveBatchItem = (itemId: string) => {
    inspectedKeysRef.current.delete(itemId);
    manualShopOverrideIdsRef.current.delete(itemId);
    const target = batchItems.find((b) => b.id === itemId);
    const nextBatch = batchItems.filter((b) => b.id !== itemId);
    if (nextBatch.length === 0) {
      onCancel();
      return;
    }
    setBatchItems(nextBatch);
    if (target) {
      const targetKey = makeFileKey(target.file);
      setFiles((prev) => prev.filter((f) => makeFileKey(f) !== targetKey));
    }
  };

  const handleUpdateBatchPlatform = (itemId: string, nextPlatform: Platform) => {
    setBatchItems((prev) =>
      prev.map((row) =>
        row.id === itemId
          ? { ...row, platform: nextPlatform, error: undefined }
          : row
      )
    );
  };

  const handleUpdateBatchShop = (itemId: string, nextShopId: string) => {
    manualShopOverrideIdsRef.current.add(itemId);
    const foundShop = shops.find((s) => s.id === nextShopId) ?? null;
    setBatchItems((prev) =>
      prev.map((row) =>
        row.id === itemId
          ? {
              ...row,
              shopId: nextShopId,
              autoMatchedShop: false,
              platform: foundShop ? foundShop.platform : row.platform,
              error: undefined,
            }
          : row
      )
    );
  };

  // ---- Execute Mode 1: Merge Same Shop ----
  const handleRunMerge = async () => {
    if (files.length === 0 || processing) return;

    const targetFiles = files.slice(0, limits.maxMergeFiles);
    setProcessing(true);
    setMergeError(null);
    setMergeFailedDetails([]);

    try {
      const commonMod = await import("@/lib/parsers/common");
      const batches: OrderBatchInput[] = [];
      const skippedFiles: Array<{ fileName: string; reason: string }> = [];
      const mergedFileNames: string[] = [];
      let sampleHeaders: string[] = [];
      let sampleRawRows: Record<string, unknown>[] = [];

      for (let i = 0; i < targetFiles.length; i++) {
        if (runAbortRef.current) return;
        const file = targetFiles[i];
        setProgress({
          current: i + 1,
          total: targetFiles.length,
          fileName: file.name,
        });
        await yieldToMainThread();
        if (runAbortRef.current) return;

        try {
          const buffer = await file.arrayBuffer();
          if (runAbortRef.current) return;
          const bytes = new Uint8Array(buffer);

          // Auto-detect first without platform bias so cross-platform mistakes are caught accurately
          const autoParsed = commonMod.parseExcelWorkbook(bytes, file.name);
          const autoMatchedOtherPlatform =
            autoParsed.detectedPlatform !== platform &&
            Boolean(
              autoParsed.suggestedMapping.orderId &&
                autoParsed.suggestedMapping.netPayout
            );

          if (autoMatchedOtherPlatform) {
            const detectedLabel =
              autoParsed.detectedPlatform === "shopee"
                ? "Shopee"
                : "TikTok Shop";
            const targetLabel =
              platform === "shopee" ? "Shopee" : "TikTok Shop";
            skippedFiles.push({
              fileName: file.name,
              reason: isEn
                ? `File matches ${detectedLabel} layout, which differs from the selected ${targetLabel} platform.`
                : `File có cấu trúc của ${detectedLabel}, khác sàn ${targetLabel} đang chọn.`,
            });
            continue;
          }

          const parsed =
            autoParsed.detectedPlatform === platform
              ? autoParsed
              : commonMod.parseExcelWorkbook(bytes, file.name, platform);

          if (parsed.rawRows.length === 0) {
            skippedFiles.push({
              fileName: file.name,
              reason: isEn
                ? "File is empty or has no order rows."
                : "File trống hoặc không có dòng dữ liệu đơn hàng.",
            });
            continue;
          }

          const { mapping: resolvedMapping } = applySavedShopColumnMap(
            parsed.suggestedMapping,
            selectedShop?.customColumnMap,
            parsed.headers
          );

          const missingCols: string[] = [];
          if (!resolvedMapping.orderId)
            missingCols.push(isEn ? "Order ID" : "Mã đơn hàng");
          if (!resolvedMapping.gmv)
            missingCols.push(isEn ? "Revenue (GMV)" : "Doanh thu (GMV)");
          if (!resolvedMapping.netPayout)
            missingCols.push(isEn ? "Net Payout" : "Tiền thực nhận");

          if (missingCols.length > 0) {
            skippedFiles.push({
              fileName: file.name,
              reason: isEn
                ? `Missing required columns: ${missingCols.join(", ")}. Audit this file individually to map columns manually.`
                : `Thiếu cột bắt buộc: ${missingCols.join(", ")}. Hãy soi lẻ file này để ghép cột thủ công.`,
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
              reason: isEn
                ? "Could not extract any valid orders from this file."
                : "Không trích xuất được đơn hàng hợp lệ nào từ file này.",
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
                : isEn
                  ? "Invalid Excel file format."
                  : "Định dạng file Excel không hợp lệ.",
          });
        }
      }

      if (batches.length === 0) {
        setMergeError(
          isEn
            ? "No valid files to merge. Please verify the selected platform (Shopee / TikTok Shop) or file format below."
            : "Không có file hợp lệ nào để gộp. Vui lòng kiểm tra lại sàn đã chọn (Shopee / TikTok Shop) hoặc định dạng file bên dưới."
        );
        setMergeFailedDetails(skippedFiles);
        return;
      }

      if (runAbortRef.current) return;

      const merged = mergeNormalizedOrderBatches(batches);
      const mergedName = buildMergedSessionFileName(
        mergedFileNames,
        platform,
        locale
      );

      if (runAbortRef.current) return;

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
      if (!runAbortRef.current) {
        setMergeError(
          err instanceof Error
            ? err.message
            : isEn
              ? "An error occurred while merging Excel files."
              : "Đã xảy ra lỗi trong quá trình gộp file Excel."
        );
      }
    } finally {
      if (!runAbortRef.current) {
        setProcessing(false);
        setProgress(null);
      }
    }
  };

  // ---- Execute Mode 2: Multi-Shop Batch Queue ----
  const handleRunBatch = async () => {
    if (processing || !canUseBatch) return;

    const eligibleSlice = batchItems.slice(0, limits.maxBatchFiles);
    const runnable = eligibleSlice.filter((item) => item.status !== "saved");
    if (runnable.length === 0) return;

    setProcessing(true);

    try {
      for (let i = 0; i < runnable.length; i++) {
        if (runAbortRef.current) break;
        const current = runnable[i];
        setProgress({
          current: i + 1,
          total: runnable.length,
          fileName: current.file.name,
        });
        setBatchItems((prev) =>
          prev.map((row) =>
            row.id === current.id
              ? { ...row, status: "processing", error: undefined }
              : row
          )
        );
        await yieldToMainThread();
        if (runAbortRef.current) break;

        const outcome = await processSingleBatchItem({
          item: current,
          shops,
          guestRowLimit: null,
          locale,
        });
        if (runAbortRef.current) break;

        setBatchItems((prev) =>
          prev.map((row) => {
            if (row.id !== current.id) return row;
            if (outcome.ok) {
              return {
                ...row,
                status: "saved",
                savedSessionId: outcome.savedSessionId,
                summary: outcome.summary,
                error: undefined,
              };
            }
            return {
              ...row,
              status: "error",
              error: outcome.error,
            };
          })
        );
      }
    } finally {
      if (!runAbortRef.current) {
        setProcessing(false);
        setProgress(null);
      }
    }
  };

  // Batch summary stats
  const batchStats = useMemo(() => {
    const eligible = batchItems.slice(0, limits.maxBatchFiles);
    let saved = 0;
    let failed = 0;
    let pending = 0;
    let totalOrders = 0;
    let totalProfit = 0;
    let totalLeak = 0;
    for (const item of eligible) {
      if (item.status === "saved") {
        saved += 1;
        totalOrders += item.summary?.totalOrders ?? 0;
        totalProfit += item.summary?.totalNetProfit ?? 0;
        totalLeak += item.summary?.potentialLeakAmount ?? 0;
      } else if (item.status === "error") {
        failed += 1;
      } else {
        pending += 1;
      }
    }
    return {
      eligibleCount: eligible.length,
      saved,
      failed,
      pending,
      runnableCount: pending + failed,
      totalOrders,
      totalProfit,
      totalLeak,
    };
  }, [batchItems, limits.maxBatchFiles]);

  const hasSavedAnyBatch = batchStats.saved > 0;

  useEffect(() => {
    const state: MultiFileGuardState =
      mode === "batch"
        ? {
            isProcessing: processing,
            mode: "batch",
            totalFiles: batchStats.eligibleCount,
            savedCount: batchStats.saved,
            unsavedCount: batchStats.runnableCount,
            currentIndex: progress?.current ?? 0,
            currentTotal: progress?.total ?? 0,
          }
        : {
            isProcessing: processing,
            mode: "merge",
            totalFiles: mergeLimitCheck.allowedCount,
            savedCount: 0,
            unsavedCount: mergeLimitCheck.allowedCount,
            currentIndex: progress?.current ?? 0,
            currentTotal: progress?.total ?? 0,
          };
    onGuardStateChangeRef.current?.(state);
  }, [
    mode,
    processing,
    batchStats.eligibleCount,
    batchStats.saved,
    batchStats.runnableCount,
    mergeLimitCheck.allowedCount,
    progress?.current,
    progress?.total,
  ]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        {/* Top Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
              {isEn
                ? `Process Multiple Excel Files (${files.length} files selected)`
                : `Xử lý nhiều file Excel cùng lúc (${files.length} file đã chọn)`}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {isEn
                ? "Choose how to process these files: merge multiple weeks/months for 1 shop, or batch-reconcile and save across multiple shops."
                : "Chọn chế độ phù hợp với bộ file của bạn: gộp nhiều tuần/tháng cho 1 shop, hoặc đối soát & lưu hàng loạt cho nhiều gian hàng."}
            </p>
          </div>

          <button
            type="button"
            disabled={processing}
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-slate-900 hover:bg-slate-900 hover:text-white disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isEn ? "Back" : "Quay lại"}
          </button>
        </div>

        {/* Mode Switcher */}
        <div
          className="mt-4 grid gap-2.5 sm:grid-cols-2"
          role="tablist"
          aria-label={isEn ? "Choose multi-file processing mode" : "Chọn chế độ xử lý nhiều file"}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "merge"}
            disabled={processing}
            onClick={() => setMode("merge")}
            className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition disabled:opacity-60 ${
              mode === "merge"
                ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <div
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                mode === "merge"
                  ? "bg-white/15 text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              <Layers className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-extrabold">
                  {isEn ? "Merge into 1 Period (Same Shop)" : "Gộp thành 1 kỳ (Cùng 1 shop)"}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    mode === "merge"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {isEn ? `Up to ${limits.maxMergeFiles} files` : `Tối đa ${limits.maxMergeFiles} file`}
                </span>
              </div>
              <p
                className={`mt-1 text-[11px] leading-snug ${
                  mode === "merge" ? "text-slate-300" : "text-slate-500"
                }`}
              >
                {isEn
                  ? "Combine multiple weekly/monthly files from the same platform into 1 combined report and auto-deduplicate overlapping order IDs."
                  : "Gộp nhiều file tuần / tháng cùng sàn thành 1 báo cáo tổng, tự lọc trùng mã đơn nếu ngày bị gối nhau."}
              </p>
            </div>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "batch"}
            disabled={processing || !canUseBatch}
            onClick={() => setMode("batch")}
            className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition disabled:opacity-60 ${
              mode === "batch"
                ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            <div
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                mode === "batch"
                  ? "bg-white/15 text-white"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              <FolderKanban className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-extrabold">
                  {isEn ? "Multi-Shop Batch Run" : "Chạy hàng loạt nhiều shop (Batch)"}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    mode === "batch"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {isEn ? `Up to ${limits.maxBatchFiles} files` : `Tối đa ${limits.maxBatchFiles} file`}
                </span>
              </div>
              <p
                className={`mt-1 text-[11px] leading-snug ${
                  mode === "batch" ? "text-slate-300" : "text-slate-500"
                }`}
              >
                {isEn
                  ? "Auto-detect Shopee/TikTok, match shops by filename, apply per-shop SKU COGS, and save all sessions to History."
                  : "Tự nhận diện Shopee/TikTok, tự gợi ý shop theo tên file, áp giá vốn SKU từng shop & lưu hàng loạt lên Lịch sử."}
              </p>
            </div>
          </button>
        </div>

        {/* Shared Unsupported Notice */}
        {extraNotice && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            <span>{extraNotice}</span>
            <button
              type="button"
              onClick={() => setExtraNotice(null)}
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
              aria-label={isEn ? "Dismiss notice" : "Đóng thông báo"}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Hidden Add-More Input shared by both modes */}
        <input
          ref={addMoreRef}
          type="file"
          multiple
          accept={SPREADSHEET_FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            if (list.length > 0) handleAddFiles(list);
            e.target.value = "";
          }}
        />

        {/* ===================== MODE 1: MERGE SAME SHOP ===================== */}
        <div key={mode} className="soisan-tab-enter">
        {mode === "merge" ? (
          <>
            <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Store className="h-3.5 w-3.5 text-slate-500" />
                  {isEn ? "Target Shop (auto-loads SKU COGS)" : "Gian hàng đích (tự nạp giá vốn SKU)"}
                </label>
                <ShopSelectorDropdown
                  shops={shops}
                  selectedShopId={selectedShopId}
                  disabled={processing}
                  onSelect={(nextId) => {
                    setSelectedShopId(nextId);
                    const found = shops.find((s) => s.id === nextId);
                    if (found) setPlatform(found.platform);
                  }}
                  emptyLabel={isEn ? "Shared (No shop assigned)" : "Dùng chung (Chưa gắn gian hàng)"}
                  ariaLabel={isEn ? "Target shop for merging files" : "Gian hàng đích khi gộp file"}
                  fullWidth
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  {isEn ? "Platform for Merged Files" : "Sàn của bộ file cần gộp"}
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

            {!mergeLimitCheck.withinLimit && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  {isEn ? (
                    <>
                      Single-shop merge supports up to{" "}
                      <strong>{limits.maxMergeFiles} files/run</strong> (full 12
                      months/year). You selected <strong>{files.length} files</strong>{" "}
                      — remove <strong>{mergeLimitCheck.excessCount} file(s)</strong>{" "}
                      or we will merge the{" "}
                      <strong>first {limits.maxMergeFiles} files</strong>.
                    </>
                  ) : (
                    <>
                      Chế độ gộp cùng 1 shop hỗ trợ tối đa{" "}
                      <strong>{limits.maxMergeFiles} file/lượt</strong> (đủ 12
                      tháng/năm). Bạn đang chọn <strong>{files.length} file</strong>{" "}
                      — hãy bỏ bớt <strong>{mergeLimitCheck.excessCount} file</strong>{" "}
                      hoặc hệ thống sẽ gộp{" "}
                      <strong>{limits.maxMergeFiles} file đầu tiên</strong>.
                    </>
                  )}
                </span>
              </div>
            )}

            <div className="mt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  {isEn
                    ? `Files to merge (${mergeLimitCheck.allowedCount} / ${limits.maxMergeFiles} will be processed)`
                    : `Danh sách file chờ gộp (${mergeLimitCheck.allowedCount} / ${limits.maxMergeFiles} file sẽ được xử lý)`}
                </span>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isEn ? "Add Excel files" : "Thêm file Excel"}
                </button>
              </div>

              <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                {files.map((file, idx) => {
                  const isBeyondCap = idx >= limits.maxMergeFiles;
                  return (
                    <div
                      key={`${makeFileKey(file)}-${idx}`}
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
                            {isBeyondCap
                              ? isEn
                                ? ` • Over ${limits.maxMergeFiles}-file limit (will be skipped)`
                                : ` • Vượt giới hạn ${limits.maxMergeFiles} file (sẽ bỏ qua)`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={processing}
                        onClick={() => handleRemoveFileAt(idx)}
                        title={isEn ? "Remove this file" : "Bỏ file này"}
                        aria-label={isEn ? `Remove file ${file.name}` : `Bỏ file ${file.name}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {mergeError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                <p className="font-bold">{mergeError}</p>
                {mergeFailedDetails.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-rose-700">
                    {mergeFailedDetails.map((item, i) => (
                      <li key={`${item.fileName}-${i}`}>
                        <strong>{item.fileName}:</strong> {item.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        ) : (
          /* ===================== MODE 2: MULTI-SHOP BATCH ===================== */
          <>
            {!batchLimitCheck.withinLimit && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    {isEn ? (
                      <>
                        Your current plan supports batch runs up to{" "}
                        <strong>{limits.maxBatchFiles} files/run</strong>. You
                        selected <strong>{batchItems.length} files</strong> — we
                        will process the{" "}
                        <strong>first {limits.maxBatchFiles} files</strong> (or
                        remove {batchLimitCheck.excessCount} extra file(s)).
                      </>
                    ) : (
                      <>
                        Gói hiện tại hỗ trợ chạy hàng loạt tối đa{" "}
                        <strong>{limits.maxBatchFiles} file/lượt</strong>. Bạn đang
                        chọn <strong>{batchItems.length} file</strong> — hệ thống sẽ
                        xử lý{" "}
                        <strong>{limits.maxBatchFiles} file đầu tiên</strong> (hoặc
                        bỏ bớt {batchLimitCheck.excessCount} file thừa).
                      </>
                    )}
                  </span>
                </div>
                {isProTier && (
                  <Link
                    href="/pricing"
                    prefetch={false}
                    className="shrink-0 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    {isEn ? "Upgrade to Agency (15 files/run) →" : "Nâng cấp Agency (15 file/lượt) →"}
                  </Link>
                )}
              </div>
            )}

            <div className="mt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    {isEn
                      ? `Reconciliation Queue (${batchLimitCheck.allowedCount} / ${limits.maxBatchFiles} files)`
                      : `Hàng đợi đối soát (${batchLimitCheck.allowedCount} / ${limits.maxBatchFiles} file)`}
                  </span>
                  {inspectingBatch && inspectProgress && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      {isEn
                        ? `Detecting platform & matching shops (${inspectProgress.current}/${inspectProgress.total})...`
                        : `Đang tự nhận sàn & gợi ý shop (${inspectProgress.current}/${inspectProgress.total})...`}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={processing}
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isEn ? "Add Excel files" : "Thêm file Excel"}
                </button>
              </div>

              <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                {batchItems.map((item, idx) => {
                  const isBeyondCap = idx >= limits.maxBatchFiles;
                  const rowLocked =
                    processing || item.status === "saved" || isBeyondCap;
                  const matchedShopObj = shops.find((s) => s.id === item.shopId);

                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col gap-2.5 px-3.5 py-3 text-xs lg:flex-row lg:items-center lg:justify-between ${
                        isBeyondCap
                          ? "bg-slate-50/80 opacity-60"
                          : item.status === "saved"
                            ? "bg-emerald-50/40"
                            : item.status === "error"
                              ? "bg-rose-50/50"
                              : ""
                      }`}
                    >
                      {/* Left: File identity + status / summary */}
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-extrabold text-slate-700 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <p
                              className="truncate font-bold text-slate-900"
                              title={item.file.name}
                            >
                              {item.file.name}
                            </p>
                            <span className="text-[10px] text-slate-400">
                              ({formatFileSize(item.file.size)}
                              {item.rowCount !== null
                                ? isEn
                                  ? ` • ${formatNumber(item.rowCount, locale)} rows`
                                  : ` • ${formatNumber(item.rowCount, locale)} dòng`
                                : ""}
                              )
                            </span>
                          </div>

                          {item.status === "saved" && item.summary ? (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isEn
                                  ? `Saved (${formatNumber(item.summary.totalOrders, locale)} orders)`
                                  : `Đã lưu (${formatNumber(item.summary.totalOrders, locale)} đơn)`}
                              </span>
                              <span className="text-slate-600 tabular-nums">
                                {isEn ? "Net profit:" : "Lãi ròng:"}{" "}
                                <strong
                                  className={
                                    item.summary.totalNetProfit < 0
                                      ? "text-rose-600"
                                      : "text-emerald-700"
                                  }
                                >
                                  {formatVnd(item.summary.totalNetProfit, locale)}
                                </strong>
                              </span>
                              {item.summary.flaggedOrdersCount > 0 && (
                                <span className="font-semibold text-rose-600">
                                  {isEn
                                    ? `${item.summary.flaggedOrdersCount} red flags (${formatVnd(item.summary.potentialLeakAmount, locale)})`
                                    : `${item.summary.flaggedOrdersCount} cờ đỏ (${formatVnd(item.summary.potentialLeakAmount, locale)})`}
                                </span>
                              )}
                              {item.savedSessionId &&
                                (processing ? (
                                  <a
                                    href={`/audit/${item.savedSessionId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 font-bold text-slate-900 underline hover:text-indigo-700"
                                  >
                                    {isEn ? "Open report (new tab)" : "Mở báo cáo (tab mới)"}
                                    <ArrowRight className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <Link
                                    href={`/audit/${item.savedSessionId}`}
                                    prefetch={false}
                                    className="inline-flex items-center gap-0.5 font-bold text-slate-900 underline hover:text-indigo-700"
                                  >
                                    {isEn ? "Open report" : "Mở báo cáo"}
                                    <ArrowRight className="h-3 w-3" />
                                  </Link>
                                ))}
                            </div>
                          ) : item.status === "processing" ? (
                            <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              {isEn
                                ? "Reconciling & saving to History..."
                                : "Đang đối soát & lưu lên lịch sử..."}
                            </p>
                          ) : item.status === "error" && item.error ? (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-rose-700">
                              <span className="font-semibold">
                                {isEn ? "Error:" : "Lỗi:"} {item.error}
                              </span>
                              {onOpenSingleFile && !processing && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenSingleFile(
                                      item.file,
                                      item.platform,
                                      item.shopId
                                    )
                                  }
                                  className="rounded-md border border-rose-300 bg-white px-2 py-0.5 text-[10px] font-bold text-rose-800 hover:bg-rose-100"
                                >
                                  {isEn ? "Audit singly to map columns →" : "Soi lẻ để sửa cột →"}
                                </button>
                              )}
                            </div>
                          ) : isBeyondCap ? (
                            <p className="mt-1 text-[11px] text-slate-500">
                              {isEn
                                ? `Over ${limits.maxBatchFiles} files/run limit (will be skipped)`
                                : `Vượt giới hạn ${limits.maxBatchFiles} file/lượt (sẽ bỏ qua)`}
                            </p>
                          ) : (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              {item.autoMatchedShop && matchedShopObj ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  {isEn ? "Auto-matched shop by filename" : "Tự gợi ý khớp tên shop"}
                                </span>
                              ) : (
                                <span>
                                  {isEn ? "Ready •" : "Sẵn sàng •"}{" "}
                                  {matchedShopObj
                                    ? isEn
                                      ? `Loads COGS from ${matchedShopObj.name}`
                                      : `Nạp giá vốn của ${matchedShopObj.name}`
                                    : isEn
                                      ? "No shop assigned"
                                      : "Chưa gắn gian hàng"}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Platform switcher + Shop dropdown + Delete */}
                      <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                          <button
                            type="button"
                            disabled={rowLocked}
                            onClick={() =>
                              handleUpdateBatchPlatform(item.id, "shopee")
                            }
                            className={`rounded-md px-2 py-1 text-[10px] font-bold transition disabled:opacity-60 ${
                              item.platform === "shopee"
                                ? "bg-orange-600 text-white"
                                : "text-slate-600 hover:text-orange-700"
                            }`}
                          >
                            Shopee
                          </button>
                          <button
                            type="button"
                            disabled={rowLocked}
                            onClick={() =>
                              handleUpdateBatchPlatform(item.id, "tiktok")
                            }
                            className={`rounded-md px-2 py-1 text-[10px] font-bold transition disabled:opacity-60 ${
                              item.platform === "tiktok"
                                ? "bg-slate-900 text-white"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            TikTok
                          </button>
                        </div>

                        <select
                          value={item.shopId}
                          disabled={rowLocked}
                          onChange={(e) =>
                            handleUpdateBatchShop(item.id, e.target.value)
                          }
                          aria-label={
                            isEn
                              ? `Choose shop for ${item.file.name}`
                              : `Chọn gian hàng cho ${item.file.name}`
                          }
                          className="max-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800 focus:border-slate-900 focus:outline-none disabled:bg-slate-50 disabled:opacity-70"
                        >
                          <option value="">
                            {isEn ? "No shop assigned" : "Chưa gắn gian hàng"}
                          </option>
                          {shops.map((s) => (
                            <option key={s.id} value={s.id}>
                              [{s.platform === "shopee" ? "SP" : "TT"}] {s.name}
                            </option>
                          ))}
                        </select>

                        {item.status !== "saved" && (
                          <button
                            type="button"
                            disabled={processing}
                            onClick={() => handleRemoveBatchItem(item.id)}
                            title={isEn ? "Remove this file" : "Bỏ file này"}
                            aria-label={isEn ? `Remove file ${item.file.name}` : `Bỏ file ${item.file.name}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Batch Completion Summary Strip */}
              {hasSavedAnyBatch && !processing && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
                  <div>
                    <p className="font-extrabold text-emerald-900">
                      {isEn
                        ? `Reconciled & saved ${batchStats.saved} / ${batchStats.eligibleCount} files (${formatNumber(batchStats.totalOrders, locale)} orders)${batchStats.failed > 0 ? ` • ${batchStats.failed} file(s) need review` : ""}`
                        : `Đã đối soát & lưu thành công ${batchStats.saved} / ${batchStats.eligibleCount} file (${formatNumber(batchStats.totalOrders, locale)} đơn)${batchStats.failed > 0 ? ` • ${batchStats.failed} file cần kiểm tra lại` : ""}`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-emerald-800 tabular-nums">
                      {isEn ? "Total net profit:" : "Tổng lãi ròng:"}{" "}
                      <strong>{formatVnd(batchStats.totalProfit, locale)}</strong> •{" "}
                      {isEn ? "Detected red flags / loss:" : "Tổng thất thoát/cờ đỏ phát hiện:"}{" "}
                      <strong className="text-rose-700">
                        {formatVnd(batchStats.totalLeak, locale)}
                      </strong>
                    </p>
                  </div>
                  <Link
                    href="/dashboard"
                    prefetch={false}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-800"
                  >
                    {isEn ? "View History & Consolidated Export" : "Xem Lịch sử & Xuất Excel Gộp"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </div>
          </>
        )}
        </div>

        {/* Shared Live Progress Bar */}
        {processing && progress && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
              <span className="inline-flex items-center gap-2 truncate">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-900" />
                {mode === "merge"
                  ? isEn
                    ? `Reading & merging file ${progress.current} / ${progress.total}:`
                    : `Đang đọc & gộp file ${progress.current} / ${progress.total}:`
                  : isEn
                    ? `Reconciling & saving file ${progress.current} / ${progress.total}:`
                    : `Đang đối soát & lưu file ${progress.current} / ${progress.total}:`}{" "}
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

        {/* Footer Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>
              {isEn
                ? "Processed sequentially inside your browser — lightweight RAM usage, raw Excel files are never uploaded."
                : "Xử lý tuần tự từng file trên trình duyệt — giữ RAM nhẹ, không tải file Excel gốc lên server."}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={onCancel}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {hasSavedAnyBatch && mode === "batch"
                ? isEn
                  ? "New Audit"
                  : "Soi lượt mới"
                : isEn
                  ? "Cancel"
                  : "Hủy"}
            </button>

            {mode === "merge" ? (
              <button
                type="button"
                disabled={processing || mergeLimitCheck.allowedCount === 0}
                onClick={() => void handleRunMerge()}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
              >
                {processing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isEn ? "Merging files..." : "Đang gộp file..."}
                  </>
                ) : (
                  <>
                    <Layers className="h-4 w-4" />
                    {isEn
                      ? `Merge & Audit (${mergeLimitCheck.allowedCount} files)`
                      : `Gộp & Soi ngay (${mergeLimitCheck.allowedCount} file)`}
                  </>
                )}
              </button>
            ) : batchStats.runnableCount > 0 ? (
              <button
                type="button"
                disabled={processing || inspectingBatch}
                onClick={() => void handleRunBatch()}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
              >
                {processing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isEn ? "Running batch..." : "Đang xử lý hàng loạt..."}
                  </>
                ) : batchStats.saved > 0 ? (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    {isEn
                      ? `Retry ${batchStats.runnableCount} unsaved file(s)`
                      : `Chạy lại ${batchStats.runnableCount} file chưa lưu`}
                  </>
                ) : (
                  <>
                    <FolderKanban className="h-4 w-4" />
                    {isEn
                      ? `Run & Save Batch (${batchStats.runnableCount} files)`
                      : `Chạy & Lưu hàng loạt (${batchStats.runnableCount} file)`}
                  </>
                )}
              </button>
            ) : (
              <Link
                href="/dashboard"
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                {isEn ? "Go to Audit History" : "Đi tới Lịch sử đối soát"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
