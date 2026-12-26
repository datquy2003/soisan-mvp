"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Download,
  AlertCircle,
  TrendingDown,
  CheckCircle2,
  Search,
  ArrowUpDown,
  Calculator,
  X,
  RotateCcw,
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import { formatVndInput, parseVndInput } from "@/lib/reconcile/formatters";
import { formatDecimal, formatPercent } from "@/lib/i18n/format";
import { useLocale } from "@/components/LocaleProvider";
import {
  getSkuSetSignature,
  isSkuOrderOutOfSync,
  orderSkusByPinnedCodes,
} from "@/lib/reconcile/sku-order";
import {
  calculateSkuPricing,
  deriveDefaultShopFeePct,
  extractSkuPricingPreset,
} from "@/lib/reconcile/pricing-simulator";
import { SPREADSHEET_FILE_ACCEPT } from "@/lib/files/mobile-file-io";
import { PaginationBar } from "@/components/PaginationBar";
import type { SkuSummary } from "@/lib/reconcile/types";

const SKU_PAGE_SIZE = 30;

interface SkuTabProps {
  skuSummaries: SkuSummary[];
  skuCosts: Record<string, number>;
  onUpdateSkuCost: (skuCode: string, cost: number | null) => void;
  onBulkMergeSkuCosts: (merged: Record<string, number>) => void;
}

export function SkuTab({
  skuSummaries,
  skuCosts,
  onUpdateSkuCost,
  onBulkMergeSkuCosts,
}: SkuTabProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const fileRef = useRef<HTMLInputElement | null>(null);
  const calcSectionRef = useRef<HTMLDivElement | null>(null);
  const generatorModRef = useRef<
    typeof import("@/lib/samples/generator") | null
  >(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(1);
  const [pinnedOrder, setPinnedOrder] = useState<string[] | null>(null);

  const defaultShopFeePct = useMemo(
    () => deriveDefaultShopFeePct(skuSummaries),
    [skuSummaries]
  );

  const defaultShopFeeBreakdown = useMemo(() => {
    let gmv = 0;
    let fees = 0;
    let tax = 0;
    for (const s of skuSummaries) {
      if (s.totalGmv > 0) {
        gmv += s.totalGmv;
        fees += s.totalFees;
        tax += s.totalTaxWithheld;
      }
    }
    if (gmv <= 0) return null;
    return {
      feeOnlyPct: Number(((fees / gmv) * 100).toFixed(1)),
      taxOnlyPct: Number(((tax / gmv) * 100).toFixed(1)),
    };
  }, [skuSummaries]);

  // Break-even & Target Margin SKU Pricing Simulator state
  const [showPricingCalc, setShowPricingCalc] = useState(false);
  const [cogsUploadError, setCogsUploadError] = useState<string | null>(null);
  const [cogsUploadNotice, setCogsUploadNotice] = useState<string | null>(null);
  const [simSelectedSku, setSimSelectedSku] = useState<{
    skuCode: string;
    productName: string;
    feeOnlyPct: number | null;
    taxOnlyPct: number | null;
  } | null>(null);
  const [simCogs, setSimCogs] = useState<number>(80_000);
  const [simFixedFee, setSimFixedFee] = useState<number>(3_000);
  const [simFeePct, setSimFeePct] = useState<number>(() => defaultShopFeePct);
  const [simAdsPct, setSimAdsPct] = useState<number>(8);
  const [simReturnPct, setSimReturnPct] = useState<number>(3);
  const [simTargetMarginPct, setSimTargetMarginPct] = useState<number>(20);
  const [simCurrentPrice, setSimCurrentPrice] = useState<number>(0);

  useEffect(() => {
    if (!simSelectedSku) {
      setSimFeePct(defaultShopFeePct);
    }
  }, [defaultShopFeePct, simSelectedSku]);

  const simResult = useMemo(
    () =>
      calculateSkuPricing({
        cogsUnit: simCogs,
        fixedFeePerOrder: simFixedFee,
        platformFeeAndTaxPct: simFeePct,
        adsPct: simAdsPct,
        returnRatePct: simReturnPct,
        targetNetMarginPct: simTargetMarginPct,
        currentSellingPrice: simCurrentPrice > 0 ? simCurrentPrice : null,
      }),
    [
      simCogs,
      simFixedFee,
      simFeePct,
      simAdsPct,
      simReturnPct,
      simTargetMarginPct,
      simCurrentPrice,
    ]
  );

  const handleLoadSkuIntoCalc = (sku: SkuSummary) => {
    const preset = extractSkuPricingPreset(sku, defaultShopFeePct);
    const hasGmv = sku.totalGmv > 0;
    setSimSelectedSku({
      skuCode: preset.skuCode,
      productName: preset.productName,
      feeOnlyPct: hasGmv
        ? Number(((sku.totalFees / sku.totalGmv) * 100).toFixed(1))
        : null,
      taxOnlyPct: hasGmv
        ? Number(((sku.totalTaxWithheld / sku.totalGmv) * 100).toFixed(1))
        : null,
    });
    setSimCogs(preset.cogsUnit);
    setSimFeePct(preset.platformFeeAndTaxPct);
    setSimReturnPct(preset.returnRatePct);
    setSimCurrentPrice(preset.currentSellingPrice);
    setShowPricingCalc(true);
    window.setTimeout(() => {
      calcSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 60);
  };

  const handleResetCalc = () => {
    setSimSelectedSku(null);
    setSimCogs(80_000);
    setSimFixedFee(3_000);
    setSimFeePct(defaultShopFeePct);
    setSimAdsPct(8);
    setSimReturnPct(3);
    setSimTargetMarginPct(20);
    setSimCurrentPrice(0);
  };

  const skuSetSignature = useMemo(
    () => getSkuSetSignature(skuSummaries),
    [skuSummaries]
  );

  useEffect(() => {
    setPinnedOrder(skuSummaries.map((s) => s.skuCode));
    // Re-freeze row order only when the SKU set changes (new file or date filter),
    // keeping rows stationary while the user types unit COGS inline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skuSetSignature]);

  const stabilizedSkus = useMemo(
    () => orderSkusByPinnedCodes(skuSummaries, pinnedOrder),
    [skuSummaries, pinnedOrder]
  );

  const orderOutOfSync = useMemo(
    () => isSkuOrderOutOfSync(skuSummaries, pinnedOrder),
    [skuSummaries, pinnedOrder]
  );

  useEffect(() => {
    let active = true;
    void import("@/lib/samples/generator").then((m) => {
      if (active) generatorModRef.current = m;
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadSkuSample = () => {
    if (generatorModRef.current) {
      generatorModRef.current.downloadSampleSkuCogsExcel();
      return;
    }
    void import("@/lib/samples/generator").then((m) => {
      generatorModRef.current = m;
      m.downloadSampleSkuCogsExcel();
    });
  };

  const { losingCount, missingCount } = useMemo(() => {
    let losing = 0;
    let missing = 0;
    for (const s of stabilizedSkus) {
      if (s.isLosingMoney) losing++;
      if (s.missingCogs) missing++;
    }
    return { losingCount: losing, missingCount: missing };
  }, [stabilizedSkus]);

  const filteredSkus = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return stabilizedSkus;
    return stabilizedSkus.filter(
      (s) =>
        s.skuCode.toLowerCase().includes(q) ||
        s.productName.toLowerCase().includes(q)
    );
  }, [stabilizedSkus, deferredQuery]);

  useEffect(() => {
    setPage(1);
  }, [deferredQuery, skuSummaries.length]);

  const pagedSkus = useMemo(() => {
    const start = (page - 1) * SKU_PAGE_SIZE;
    return filteredSkus.slice(start, start + SKU_PAGE_SIZE);
  }, [filteredSkus, page]);

  const handleCogsUpload = async (file: File) => {
    setCogsUploadError(null);
    setCogsUploadNotice(null);
    try {
      const [buffer, { parseSkuCogsFile }] = await Promise.all([
        file.arrayBuffer(),
        import("@/lib/parsers/common"),
      ]);
      const parsed = parseSkuCogsFile(buffer, file.name);
      const count = Object.keys(parsed).length;
      if (count === 0) {
        setCogsUploadError(
          isEn
            ? `File "${file.name}" does not contain any valid SKU / COGS rows. Your existing COGS table was kept unchanged.`
            : `File "${file.name}" không chứa dòng Mã SKU / Giá vốn hợp lệ nào. Bảng giá vốn hiện tại vẫn được giữ nguyên.`
        );
        return;
      }
      onBulkMergeSkuCosts({ ...skuCosts, ...parsed });
      setCogsUploadNotice(
        isEn
          ? `Successfully loaded COGS for ${count} SKUs from "${file.name}".`
          : `Đã nạp thành công giá vốn cho ${count} mã SKU từ "${file.name}".`
      );
      window.setTimeout(() => setCogsUploadNotice(null), 3500);
    } catch (err) {
      setCogsUploadError(
        isEn
          ? `Could not read COGS file "${file.name}": ${err instanceof Error ? err.message : "Invalid format"}`
          : `Không thể đọc file giá vốn "${file.name}": ${err instanceof Error ? err.message : "Định dạng không hợp lệ"}`
      );
    }
  };

  return (
    <div className="space-y-5">
      {cogsUploadError && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          <span>{cogsUploadError}</span>
          <button
            type="button"
            onClick={() => setCogsUploadError(null)}
            className="shrink-0 rounded px-1.5 py-0.5 text-rose-500 hover:bg-rose-100"
          >
            ✕
          </button>
        </div>
      )}
      {cogsUploadNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
          {cogsUploadNotice}
        </div>
      )}
      {/* Top Banner + Bulk Upload COGS */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900">
            {isEn
              ? "Per-SKU Profitability & Cost of Goods Sold (COGS)"
              : "Bảng hiệu quả lợi nhuận theo từng mã SKU & Nhập giá vốn (COGS)"}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {isEn ? (
              <>
                Enter unit COGS directly below (saved automatically and recalculates net profit instantly) or upload a 2-column Excel file (<code>SKU</code>, <code>COGS</code>).
              </>
            ) : (
              <>
                Nhập trực tiếp giá vốn vào từng dòng bên dưới (tự động lưu trên máy và tính lại lãi ròng ngay lập tức) hoặc tải file Excel 2 cột (<code>Mã SKU</code>, <code>Giá vốn</code>).
              </>
            )}
          </p>
        </div>
        <div className="min-w-0 shrink-0">
          <input
            ref={fileRef}
            type="file"
            accept={SPREADSHEET_FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleCogsUpload(f);
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowPricingCalc((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition ${
                showPricingCalc
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100"
              }`}
            >
              <Calculator className="h-3.5 w-3.5" />
              {isEn ? "Break-Even Calculator" : "Máy tính giá hòa vốn"}
            </button>
            <button
              type="button"
              onClick={handleDownloadSkuSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              {isEn ? "Download COGS Template (.xlsx)" : "Tải mẫu Giá vốn (.xlsx)"}
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" />
              {isEn ? "Import COGS File (.xlsx / .csv)" : "Import file Giá vốn (.xlsx / .csv)"}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible SKU Break-even & Pricing Simulator */}
      {showPricingCalc && (
        <div
          ref={calcSectionRef}
          className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                <Calculator className="h-4 w-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {isEn
                      ? "SKU Break-Even & Target Price Calculator"
                      : "Máy tính Điểm hòa vốn & Định giá bán SKU"}
                  </h3>
                  {simSelectedSku && (
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                      {isEn ? "Loaded:" : "Đang nạp:"} {simSelectedSku.skuCode}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {simSelectedSku
                    ? isEn
                      ? `${simSelectedSku.productName} — pre-filled with actual Fee + Tax % and average selling price from this report.`
                      : `${simSelectedSku.productName} — đã tự lấy % Phí + Thuế và Giá bán TB từ file vừa đối soát.`
                    : isEn
                      ? `Uses average Fee + Tax rate from this file (${formatDecimal(defaultShopFeePct, 1, locale)}%). Click "Pricing" on any SKU row to load its exact numbers.`
                      : `Tự động lấy tỷ lệ Phí + Thuế trung bình từ file này (${formatDecimal(defaultShopFeePct, 1, locale)}%). Bấm "Định giá" ở bất kỳ dòng SKU nào để nạp số liệu tức thì.`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetCalc}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" />
                {isEn ? "Reset" : "Đặt lại"}
              </button>
              <button
                type="button"
                onClick={() => setShowPricingCalc(false)}
                aria-label={isEn ? "Collapse break-even calculator" : "Thu gọn máy tính giá hòa vốn"}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="block font-bold text-slate-700">
                {isEn ? "Unit Purchase Cost / COGS (VND)" : "Giá vốn nhập / SP (VNĐ)"}
              </span>
              <input
                type="number"
                min={0}
                step={1000}
                value={simCogs}
                onChange={(e) =>
                  setSimCogs(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-bold text-slate-700">
                {isEn ? "Packaging + Infra / order (VND)" : "Đóng gói + Hạ tầng / đơn (VNĐ)"}
              </span>
              <input
                type="number"
                min={0}
                step={500}
                value={simFixedFee}
                onChange={(e) =>
                  setSimFixedFee(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-bold text-slate-700">
                {isEn ? "Platform + Aff + Tax (%)" : "Phí sàn + Aff + Thuế (%)"}
              </span>
              <input
                type="number"
                min={0}
                max={95}
                step={0.5}
                value={simFeePct}
                onChange={(e) =>
                  setSimFeePct(
                    Math.min(95, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
              {simSelectedSku &&
              simSelectedSku.feeOnlyPct !== null &&
              simSelectedSku.taxOnlyPct !== null ? (
                <span className="block text-[10px] font-medium text-slate-500 tabular-nums">
                  {isEn
                    ? `Includes Fees+Aff ${formatDecimal(simSelectedSku.feeOnlyPct, 1, locale)}% + Tax ${formatDecimal(simSelectedSku.taxOnlyPct, 1, locale)}%`
                    : `Gồm Phí+Aff ${formatDecimal(simSelectedSku.feeOnlyPct, 1, locale)}% + Thuế sàn ${formatDecimal(simSelectedSku.taxOnlyPct, 1, locale)}%`}
                </span>
              ) : defaultShopFeeBreakdown ? (
                <span className="block text-[10px] font-medium text-slate-500 tabular-nums">
                  {isEn
                    ? `File avg: Fees+Aff ${formatDecimal(defaultShopFeeBreakdown.feeOnlyPct, 1, locale)}% + Tax ${formatDecimal(defaultShopFeeBreakdown.taxOnlyPct, 1, locale)}%`
                    : `TB file: Phí+Aff ${formatDecimal(defaultShopFeeBreakdown.feeOnlyPct, 1, locale)}% + Thuế ${formatDecimal(defaultShopFeeBreakdown.taxOnlyPct, 1, locale)}%`}
                </span>
              ) : null}
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-bold text-slate-700">
                {isEn ? "Est. Ad Spend (%)" : "Chi phí Ads dự kiến (%)"}
              </span>
              <input
                type="number"
                min={0}
                max={80}
                step={0.5}
                value={simAdsPct}
                onChange={(e) =>
                  setSimAdsPct(
                    Math.min(80, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-bold text-slate-700">
                {isEn ? "Return / Refund Buffer (%)" : "Dự phòng hoàn / bom (%)"}
              </span>
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={simReturnPct}
                onChange={(e) =>
                  setSimReturnPct(
                    Math.min(50, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-bold text-slate-700">
                {isEn ? "Target Net Margin (%)" : "Biên lãi ròng mục tiêu (%)"}
              </span>
              <input
                type="number"
                min={0}
                max={80}
                step={1}
                value={simTargetMarginPct}
                onChange={(e) =>
                  setSimTargetMarginPct(
                    Math.min(80, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="block font-bold text-slate-700">
                {isEn
                  ? "Current Listed Selling Price (VND — optional profit check)"
                  : "Giá bán đang niêm yết (VNĐ — tùy chọn để so sánh lãi/lỗ)"}
              </span>
              <input
                type="number"
                min={0}
                step={1000}
                placeholder={
                  isEn
                    ? "e.g. 199000 or click Pricing on a SKU row"
                    : "VD: 199000 hoặc bấm Định giá ở bảng SKU"
                }
                value={simCurrentPrice > 0 ? simCurrentPrice : ""}
                onChange={(e) =>
                  setSimCurrentPrice(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </label>
          </div>

          {/* Calculated Outputs */}
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
              <div className="font-bold uppercase tracking-wide text-amber-800">
                {isEn ? "Minimum BREAK-EVEN Price" : "Giá tối thiểu để HÒA VỐN"}
              </div>
              {simResult.breakEvenFeasible && simResult.breakEvenPrice !== null ? (
                <>
                  <div className="mt-1.5 text-2xl font-extrabold text-amber-900 tabular-nums">
                    {formatVnd(simResult.breakEvenPrice, locale)}
                  </div>
                  <div className="mt-1 text-[11px] text-amber-800">
                    {isEn ? "Selling below this loses money • Total variable cost " : "Bán dưới mức này là lỗ • Chi phí biến đổi tổng "}
                    <strong>{formatDecimal(simResult.totalVariablePct, 1, locale)}%</strong>
                  </div>
                </>
              ) : (
                <div className="mt-2 font-bold text-rose-700">
                  {isEn
                    ? `Infeasible: Total variable cost (${formatDecimal(simResult.totalVariablePct, 1, locale)}%) ≥ 100% of price!`
                    : `Không khả thi: Tổng % biến đổi (${formatDecimal(simResult.totalVariablePct, 1, locale)}%) ≥ 100% doanh thu!`}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
              <div className="font-bold uppercase tracking-wide text-emerald-800">
                {isEn
                  ? `Recommended Price (${simTargetMarginPct}% Margin)`
                  : `Giá đề xuất (Lãi ròng ${simTargetMarginPct}%)`}
              </div>
              {simResult.targetFeasible && simResult.targetPrice !== null ? (
                <>
                  <div className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
                    {formatVnd(simResult.targetPrice, locale)}
                  </div>
                  <div className="mt-1 text-[11px] text-emerald-800">
                    {isEn ? "Net profit per unit: " : "Lãi thực bỏ túi: "}
                    <strong>{formatVnd(simResult.profitAtTargetPrice ?? 0, locale)}</strong>
                    {isEn ? "/unit (rounded to 1,000₫)" : "/SP (đã làm tròn nghìn)"}
                  </div>
                </>
              ) : (
                <div className="mt-2 font-bold text-rose-700">
                  {isEn
                    ? "Variable % + target margin ≥ 100% — reduce Ad Spend % or lower target margin."
                    : "Tổng % biến đổi + % lãi mục tiêu ≥ 100% — hãy giảm % Ads hoặc hạ biên lãi mục tiêu."}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs">
              <div className="font-bold uppercase tracking-wide text-slate-600">
                {isEn ? "Current Price Check" : "So sánh giá đang bán"}
              </div>
              {simCurrentPrice > 0 && simResult.currentNetProfitPerUnit !== null ? (
                <>
                  <div
                    className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                      simResult.currentNetProfitPerUnit < 0
                        ? "text-rose-600"
                        : "text-emerald-700"
                    }`}
                  >
                    {simResult.currentNetProfitPerUnit >= 0 ? "+" : ""}
                    {formatVnd(simResult.currentNetProfitPerUnit, locale)}
                    {isEn ? "/unit" : "/SP"}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {isEn ? "Actual margin " : "Biên thực tế "}
                    <strong>
                      {formatDecimal(simResult.currentNetMarginPct ?? 0, 1, locale)}%
                    </strong>
                    {simResult.gapToBreakEven !== null &&
                    simResult.gapToBreakEven > 0 ? (
                      <span className="ml-1 font-bold text-rose-600">
                        {isEn
                          ? `• Raise by at least +${formatVnd(simResult.gapToBreakEven, locale)} to break even`
                          : `• Cần tăng tối thiểu +${formatVnd(simResult.gapToBreakEven, locale)} để hết lỗ`}
                      </span>
                    ) : simResult.gapToTarget !== null &&
                      simResult.gapToTarget > 0 ? (
                      <span className="ml-1 font-semibold text-amber-800">
                        {isEn
                          ? `• Raise +${formatVnd(simResult.gapToTarget, locale)} to hit ${simTargetMarginPct}% margin`
                          : `• Tăng +${formatVnd(simResult.gapToTarget, locale)} để đạt ${simTargetMarginPct}% lãi`}
                      </span>
                    ) : simResult.targetPrice !== null ? (
                      <span className="ml-1 font-semibold text-emerald-700">
                        {isEn ? "• Meets/exceeds profit target!" : "• Đang đạt/vượt mục tiêu lãi!"}
                      </span>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  {isEn ? (
                    <>
                      Enter your current selling price above or click <strong>Pricing</strong> on any SKU row below to see your exact profit or loss per unit.
                    </>
                  ) : (
                    <>
                      Nhập giá đang bán ở ô trên hoặc bấm <strong>Định giá</strong> ở 1 dòng SKU bên dưới để biết ngay mỗi đơn đang dư hay hụt bao nhiêu.
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Alerts */}
      {(losingCount > 0 || missingCount > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {losingCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                {isEn ? (
                  <>
                    <strong>Alert: {losingCount} SKUs are losing net profit!</strong>{" "}
                    Review stacked Seller Vouchers, Affiliate commissions, or increase selling price.
                  </>
                ) : (
                  <>
                    <strong>Cảnh báo: {losingCount} mã SKU đang bán lỗ ròng!</strong>{" "}
                    Kiểm tra lại cài đặt Voucher Shop chồng chéo với hoa hồng Affiliate hoặc tăng giá bán.
                  </>
                )}
              </div>
            </div>
          )}
          {missingCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                {isEn ? (
                  <>
                    <strong>{missingCount} SKUs are missing COGS.</strong> Enter purchase costs to avoid inflated profit figures.
                  </>
                ) : (
                  <>
                    <strong>{missingCount} mã SKU chưa có giá vốn.</strong> Hãy nhập giá nhập hàng để tránh báo cáo bị lãi ảo.
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SKU Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {(skuSummaries.length > 10 || orderOutOfSync) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">
                {isEn
                  ? `SKU List (${filteredSkus.length}/${skuSummaries.length} SKUs)`
                  : `Danh sách SKU (${filteredSkus.length}/${skuSummaries.length} mã)`}
              </span>
              {orderOutOfSync && (
                <button
                  type="button"
                  onClick={() =>
                    setPinnedOrder(skuSummaries.map((s) => s.skuCode))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 transition hover:bg-slate-100"
                >
                  <ArrowUpDown className="h-3 w-3" />
                  {isEn ? "Re-sort by Profit/Loss" : "Sắp xếp lại theo lãi/lỗ"}
                </button>
              )}
            </div>
            {skuSummaries.length > 10 && (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={isEn ? "Search SKU or product name..." : "Tìm mã SKU hoặc tên sản phẩm..."}
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}
          </div>
        )}
        <div className="overflow-x-auto [contain:layout_style]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">
                  {isEn ? "SKU / Product Name" : "Mã SKU / Tên sản phẩm"}
                </th>
                <th
                  className="px-4 py-3 text-right"
                  title={
                    isEn
                      ? "Delivered units sold (COGS applies to delivered units only; returned orders = 0₫ COGS) / Returned orders"
                      : "Số lượng SP giao thành công (chỉ tính giá vốn cho đơn thành công; đơn hoàn = 0₫ giá vốn) / Số đơn hoàn"
                  }
                >
                  {isEn ? "Delivered / Ret." : "SL Thành công / Hoàn"}
                </th>
                <th className="px-4 py-3 text-right">{isEn ? "Total GMV" : "Tổng GMV"}</th>
                <th className="px-4 py-3 text-right">{isEn ? "Fees + Aff" : "Phí + Aff"}</th>
                <th className="px-4 py-3 text-right">{isEn ? "Net Payout" : "Thực nhận"}</th>
                <th className="px-4 py-3 text-right">
                  {isEn ? "Unit COGS (Editable)" : "Giá vốn / SP (Nhập tay)"}
                </th>
                <th className="px-4 py-3 text-right">{isEn ? "SKU Net Profit" : "Lãi ròng SKU"}</th>
                <th className="px-4 py-3 text-center">{isEn ? "Status" : "Trạng thái"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(() => {
                const hasReturnedOnPage = pagedSkus.some(
                  (item) => item.returnedOrders > 0
                );
                return pagedSkus.map((sku) => (
                <tr
                  key={sku.skuCode}
                  className={
                    sku.isLosingMoney
                      ? "bg-rose-50/50 hover:bg-rose-50"
                      : "hover:bg-slate-50"
                  }
                >
                  <td className="px-4 py-3">
                    <div className="font-mono font-bold text-slate-900">
                      {sku.skuCode}
                    </div>
                    <div className="mt-0.5 max-w-xs truncate text-[11px] text-slate-500">
                      {sku.productName}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                    {hasReturnedOnPage ? (
                      <div className="inline-grid grid-cols-[minmax(2ch,auto)_58px] items-baseline justify-end gap-1">
                        <span className="text-right font-semibold text-slate-900">
                          {sku.unitsSold}
                        </span>
                        {sku.returnedOrders > 0 ? (
                          <span className="text-left text-rose-600">
                            / {sku.returnedOrders} {isEn ? "ret." : "hoàn"}
                          </span>
                        ) : (
                          <span aria-hidden="true" />
                        )}
                      </div>
                    ) : (
                      <span className="font-semibold text-slate-900">
                        {sku.unitsSold}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {formatVnd(sku.totalGmv, locale)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-orange-700">
                    {formatVnd(sku.totalFees, locale)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {formatVnd(sku.totalNetPayout, locale)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={
                        isEn ? `Unit COGS for ${sku.skuCode}` : `Giá vốn đơn vị ${sku.skuCode}`
                      }
                      placeholder={isEn ? "Enter COGS..." : "Nhập giá vốn..."}
                      value={formatVndInput(sku.cogsUnit, locale)}
                      onChange={(e) => {
                        onUpdateSkuCost(
                          sku.skuCode,
                          parseVndInput(e.target.value)
                        );
                      }}
                      className={`w-32 rounded-lg border px-2.5 py-1 text-right text-xs font-semibold tabular-nums focus:outline-none ${
                        sku.missingCogs
                          ? "border-amber-400 bg-amber-50 text-amber-900 focus:border-amber-600"
                          : "border-slate-300 bg-white text-slate-900 focus:border-slate-900"
                      }`}
                    />
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-extrabold tabular-nums ${
                      sku.totalNetProfit < 0
                        ? "text-rose-600"
                        : "text-emerald-700"
                    }`}
                  >
                    <div>{formatVnd(sku.totalNetProfit, locale)}</div>
                    <div className="text-[10px] font-medium text-slate-400">
                      {sku.totalGmv > 0
                        ? `${isEn ? "Margin" : "Biên"} ${formatPercent(sku.profitMargin, 1, locale)}`
                        : isEn
                          ? "No delivered GMV"
                          : "Không có GMV bán"}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-center">
                    <div className="inline-grid grid-cols-[112px_84px] items-center gap-2">
                      {sku.missingCogs ? (
                        <span className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          {isEn ? "Missing COGS" : "Thiếu giá vốn"}
                        </span>
                      ) : sku.isLosingMoney ? (
                        <span className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-full border border-rose-200 bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                          {isEn ? "LOSING" : "ĐANG BÁN LỖ"}
                        </span>
                      ) : (
                        <span className="inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          {isEn ? "Profitable" : "Có lãi"}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleLoadSkuIntoCalc(sku)}
                        title={
                          isEn
                            ? "Calculate break-even & recommended selling price for this SKU"
                            : "Tính giá hòa vốn & giá đề xuất cho SKU này"
                        }
                        className="inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
                      >
                        <Calculator className="h-3 w-3 shrink-0" />
                        {isEn ? "Pricing" : "Định giá"}
                      </button>
                    </div>
                  </td>
                </tr>
              ));
              })()}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={page}
          totalItems={filteredSkus.length}
          pageSize={SKU_PAGE_SIZE}
          itemUnit={isEn ? "SKUs" : "mã SKU"}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
