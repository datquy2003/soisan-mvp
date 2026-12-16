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
} from "lucide-react";
import { formatVnd } from "@/lib/reconcile/engine";
import {
  getSkuSetSignature,
  isSkuOrderOutOfSync,
  orderSkusByPinnedCodes,
} from "@/lib/reconcile/sku-order";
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
  const fileRef = useRef<HTMLInputElement | null>(null);
  const generatorModRef = useRef<
    typeof import("@/lib/samples/generator") | null
  >(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(1);
  const [pinnedOrder, setPinnedOrder] = useState<string[] | null>(null);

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
    const [buffer, { parseSkuCogsFile }] = await Promise.all([
      file.arrayBuffer(),
      import("@/lib/parsers/common"),
    ]);
    const parsed = parseSkuCogsFile(buffer, file.name);
    if (Object.keys(parsed).length > 0) {
      onBulkMergeSkuCosts({ ...skuCosts, ...parsed });
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Banner + Bulk Upload COGS */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Bảng hiệu quả lợi nhuận theo từng mã SKU &amp; Nhập giá vốn (COGS)
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Nhập trực tiếp giá vốn vào từng dòng bên dưới (tự động lưu trên máy và tính lại lãi ròng ngay lập tức) hoặc tải file Excel 2 cột (<code>Mã SKU</code>, <code>Giá vốn</code>).
          </p>
        </div>
        <div className="shrink-0">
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
              onClick={handleDownloadSkuSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              Tải mẫu Giá vốn (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" />
              Import file Giá vốn (.xlsx / .csv)
            </button>
          </div>
        </div>
      </div>

      {/* Alerts */}
      {(losingCount > 0 || missingCount > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {losingCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <strong>Cảnh báo: {losingCount} mã SKU đang bán lỗ ròng!</strong>{" "}
                Kiểm tra lại cài đặt Voucher Shop chồng chéo với hoa hồng Affiliate hoặc tăng giá bán.
              </div>
            </div>
          )}
          {missingCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>{missingCount} mã SKU chưa có giá vốn.</strong> Hãy nhập giá nhập hàng để tránh báo cáo bị lãi ảo.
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
                Danh sách SKU ({filteredSkus.length}/{skuSummaries.length} mã)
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
                  Sắp xếp lại theo lãi/lỗ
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
                  placeholder="Tìm mã SKU hoặc tên sản phẩm..."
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
                <th className="px-4 py-3">Mã SKU / Tên sản phẩm</th>
                <th className="px-4 py-3 text-right">SL Bán / Hoàn</th>
                <th className="px-4 py-3 text-right">Tổng GMV</th>
                <th className="px-4 py-3 text-right">Phí + Aff</th>
                <th className="px-4 py-3 text-right">Thực nhận</th>
                <th className="px-4 py-3 text-right">Giá vốn / SP (Nhập tay)</th>
                <th className="px-4 py-3 text-right">Lãi ròng SKU</th>
                <th className="px-4 py-3 text-center">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedSkus.map((sku) => (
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
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="font-semibold text-slate-900">
                      {sku.unitsSold}
                    </span>
                    {sku.returnedOrders > 0 && (
                      <span className="ml-1 text-rose-600">
                        / {sku.returnedOrders} hoàn
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {formatVnd(sku.totalGmv)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-orange-700">
                    {formatVnd(sku.totalFees)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {formatVnd(sku.totalNetPayout)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      placeholder="Nhập giá vốn..."
                      value={sku.cogsUnit === null ? "" : sku.cogsUnit}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          onUpdateSkuCost(sku.skuCode, null);
                        } else {
                          onUpdateSkuCost(sku.skuCode, Math.max(0, Number(raw) || 0));
                        }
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
                    <div>{formatVnd(sku.totalNetProfit)}</div>
                    <div className="text-[10px] font-medium text-slate-400">
                      Biên {(sku.profitMargin * 100).toFixed(1)}%
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    {sku.missingCogs ? (
                      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        Thiếu giá vốn
                      </span>
                    ) : sku.isLosingMoney ? (
                      <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                        ĐANG BÁN LỖ
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Có lãi
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={page}
          totalItems={filteredSkus.length}
          pageSize={SKU_PAGE_SIZE}
          itemUnit="mã SKU"
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
