"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  FileSpreadsheet,
  Upload,
  ShieldCheck,
  Sparkles,
  Download,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FilePlus2,
  X,
  Store,
  Plus,
  BookOpen,
  ChevronDown,
  Info,
  Lock,
} from "lucide-react";
import { SPREADSHEET_FILE_ACCEPT } from "@/lib/files/mobile-file-io";
import { PLANS } from "@/lib/payments/vietqr";
import { ShopSelectorDropdown } from "@/components/ShopSelectorDropdown";
import type { ShopRecord } from "@/lib/db/types";
import type { Platform } from "@/lib/reconcile/types";

const HOME_VALUE_PILLARS: ReadonlyArray<{ title: string; desc: string }> = [
  {
    title: "7 Luật Cờ Đỏ & Giam tiền >15 ngày",
    desc: "Bắt đơn lỗ, sàn trả thiếu, hoàn sót phí, lệch cước ship và đơn giao xong chưa về tiền.",
  },
  {
    title: "Đua hạn khiếu nại & Gom Ticket 1 chạm",
    desc: "Đếm ngược hạn chót 7/14 ngày tránh mất trắng tiền đòi sàn, bóc tách từng đơn và copy mẫu Ticket.",
  },
  {
    title: "Sổ chi tiết 21 cột & Excel 4 Sheet",
    desc: "Biểu đồ lãi/lỗ theo ngày, bảng kế toán chuẩn 21 cột ([1]–[21]) và tách riêng thuế sàn khấu trừ hộ.",
  },
  {
    title: "Giá vốn SKU Cloud & Tính giá hòa vốn",
    desc: "Lưu cố định giá vốn theo từng shop, tự cảnh báo mã bán lỗ và tính giá bán hòa vốn theo phí & thuế thật.",
  },
  {
    title: "Gộp nhiều file & Đối soát đa gian hàng",
    desc: "Gộp tới 12 file/shop thành 1 báo cáo, soi hàng loạt tới 15 shop và xuất Excel gộp gắn tên thương hiệu.",
  },
  {
    title: "So sánh 2 kỳ & Theo dõi ROI đòi sàn",
    desc: "Đối chiếu tăng/giảm doanh thu, phí sàn, lãi ròng giữa 2 kỳ và thống kê tổng tiền đã đòi lại từ sàn.",
  },
];

interface UploadPanelProps {
  selectedPlatform: Platform;
  onSelectPlatform: (p: Platform) => void;
  shops?: ShopRecord[];
  lockedShopIds?: ReadonlySet<string>;
  canAutoLoadSkuCogs?: boolean;
  selectedShopId?: string;
  onSelectShopId?: (shopId: string) => void;
  isLoggedIn?: boolean;
  shopsLoading?: boolean;
  canMultiFile?: boolean;
  maxMergeFiles?: number;
  maxBatchFiles?: number;
  onFileSelected: (file: File, platform: Platform) => void;
  onMultipleFilesSelected?: (files: File[], platform: Platform) => void;
  onOrderReportSelected?: (file: File | null) => void;
  stagedOrderReportName?: string | null;
  onLoadSample: (platform: Platform) => void;
  errorMessage: string | null;
}

export function UploadPanel({
  selectedPlatform,
  onSelectPlatform,
  shops = [],
  lockedShopIds,
  canAutoLoadSkuCogs = false,
  selectedShopId = "",
  onSelectShopId,
  isLoggedIn = false,
  shopsLoading = false,
  canMultiFile = false,
  maxMergeFiles = 1,
  maxBatchFiles = 1,
  onFileSelected,
  onMultipleFilesSelected,
  onOrderReportSelected,
  stagedOrderReportName,
  onLoadSample,
  errorMessage,
}: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const orderReportInputRef = useRef<HTMLInputElement | null>(null);
  const generatorModRef = useRef<
    typeof import("@/lib/samples/generator") | null
  >(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showOrderExtra, setShowOrderExtra] = useState(false);
  const [showUploadTips, setShowUploadTips] = useState(false);

  // Pre-warm Excel sample generator so mobile Safari preserves the tap gesture on download
  useEffect(() => {
    let active = true;
    void import("@/lib/samples/generator").then((m) => {
      if (active) generatorModRef.current = m;
    });
    return () => {
      active = false;
    };
  }, []);

  const [downloadedSample, setDownloadedSample] = useState<Platform | null>(
    null
  );
  const sampleDownloadTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (sampleDownloadTimerRef.current !== null) {
        window.clearTimeout(sampleDownloadTimerRef.current);
      }
    };
  }, []);

  const flashSampleDownloaded = (platform: Platform) => {
    if (sampleDownloadTimerRef.current !== null) {
      window.clearTimeout(sampleDownloadTimerRef.current);
    }
    setDownloadedSample(platform);
    sampleDownloadTimerRef.current = window.setTimeout(() => {
      setDownloadedSample(null);
      sampleDownloadTimerRef.current = null;
    }, 2600);
  };

  const handleDownloadSampleFile = (platform: Platform) => {
    if (generatorModRef.current) {
      generatorModRef.current.downloadSampleExcel(platform);
      flashSampleDownloaded(platform);
      return;
    }
    void import("@/lib/samples/generator").then((m) => {
      generatorModRef.current = m;
      m.downloadSampleExcel(platform);
      flashSampleDownloaded(platform);
    });
  };

  const handleDownloadOrderSample = () => {
    if (generatorModRef.current) {
      generatorModRef.current.downloadSampleOrderReportExcel(selectedPlatform);
      return;
    }
    void import("@/lib/samples/generator").then((m) => {
      generatorModRef.current = m;
      m.downloadSampleOrderReportExcel(selectedPlatform);
    });
  };

  const selectedShop = shops.find((s) => s.id === selectedShopId) ?? null;

  const dispatchPickedFiles = (fileList: FileList | null) => {
    const picked = Array.from(fileList ?? []);
    if (picked.length === 0) return;
    if (picked.length === 1) {
      onFileSelected(picked[0], selectedPlatform);
      return;
    }
    if (onMultipleFilesSelected) {
      onMultipleFilesSelected(picked, selectedPlatform);
    } else {
      onFileSelected(picked[0], selectedPlatform);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    dispatchPickedFiles(e.dataTransfer.files);
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:py-11">
      {/* Focused Hero */}
      <div className="mb-7 text-center">
        <div className="mb-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            100% xử lý trên trình duyệt — Không lưu file Excel gốc
          </span>
          <span className="hidden text-slate-300 sm:inline">•</span>
          <Link
            href="/guide"
            className="inline-flex items-center gap-1 py-2 font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 transition hover:text-slate-950 hover:decoration-slate-900 sm:py-0"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Hướng dẫn 60 giây
          </Link>
        </div>

        <h1 className="text-balance text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          SoiSàn — Đối soát Excel <span className="text-orange-600">Shopee</span>{" "}
          &amp; <span className="text-slate-950">TikTok Shop</span> trong 30 giây
        </h1>
        <p className="mx-auto mt-2.5 max-w-2xl text-pretty text-sm text-slate-500 sm:text-base">
          Công cụ <strong className="font-semibold text-slate-700">Soi Sàn</strong>{" "}
          (soisan.io.vn) giúp đối soát doanh thu sàn thương mại điện tử: bắt ngay
          đơn lỗ, đơn hoàn sót phí, đơn giam tiền &gt;15 ngày và xuất bảng kê
          chuẩn kế toán.
        </p>
      </div>

      {/* Streamlined Single-Control Shop Selector */}
      {shops.length > 0 && onSelectShopId ? (
        <div className="mb-5 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Store className="h-3.5 w-3.5 text-slate-400" />
                Gian hàng:
              </span>

              {shops.length <= 5 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectShopId("")}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      selectedShopId === ""
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Dùng chung
                  </button>
                  {shops.map((s) => {
                    const isLocked = Boolean(lockedShopIds?.has(s.id));
                    const active = !isLocked && selectedShopId === s.id;
                    const isShopee = s.platform === "shopee";
                    return (
                      <button
                        key={s.id}
                        type="button"
                        disabled={isLocked}
                        aria-disabled={isLocked}
                        title={
                          isLocked
                            ? "Gian hàng cũ đang tạm khóa do vượt giới hạn gói hiện tại — nâng cấp để mở khóa"
                            : undefined
                        }
                        onClick={() => {
                          if (!isLocked) onSelectShopId(s.id);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          isLocked
                            ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 opacity-65"
                            : active
                              ? isShopee
                                ? "border-orange-600 bg-orange-600 text-white"
                                : "border-slate-900 bg-slate-900 text-white"
                              : isShopee
                                ? "border-orange-200 bg-orange-50/70 text-orange-800 hover:border-orange-300 hover:bg-orange-100/70"
                                : "border-slate-300 bg-white text-slate-800 hover:border-slate-400 hover:bg-slate-50"
                        }`}
                      >
                        {isLocked ? (
                          <Lock className="h-3 w-3 shrink-0 text-amber-600" />
                        ) : (
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isShopee
                                ? active
                                  ? "bg-white"
                                  : "bg-orange-500"
                                : active
                                  ? "bg-white"
                                  : "bg-slate-900"
                            }`}
                          />
                        )}
                        <span>{s.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <ShopSelectorDropdown
                  shops={shops}
                  selectedShopId={selectedShopId}
                  onSelect={onSelectShopId}
                  lockedShopIds={lockedShopIds}
                  lockedFooterHint={
                    lockedShopIds && lockedShopIds.size > 0
                      ? `${lockedShopIds.size} gian hàng cũ đang tạm khóa theo gói hiện tại — nâng cấp để mở khóa.`
                      : undefined
                  }
                  emptyLabel="Dùng chung (Chưa chọn gian hàng)"
                  ariaLabel="Chọn gian hàng đối soát"
                  compact
                />
              )}
            </div>

            <Link
              href={`/dashboard?action=create-shop&platform=${selectedPlatform}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              title="Thêm hoặc quản lý gian hàng"
            >
              <Plus className="h-3.5 w-3.5" />
              Quản lý shop
            </Link>
          </div>

          {lockedShopIds && lockedShopIds.size > 0 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-amber-100 pt-2 text-[11px] font-medium text-amber-900">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3 w-3 shrink-0 text-amber-600" />
                <span>
                  <strong>{lockedShopIds.size} gian hàng cũ</strong> đang tạm
                  khóa do vượt giới hạn gói hiện tại (dữ liệu vẫn giữ nguyên
                  100%).
                </span>
              </span>
              <Link
                href="/pricing"
                className="font-bold text-indigo-700 underline hover:text-indigo-900"
              >
                Nâng cấp mở khóa →
              </Link>
            </div>
          )}

          {selectedShop && !lockedShopIds?.has(selectedShop.id) && (
            <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-emerald-700">
              <CheckCircle2 className="mr-1 inline h-3 w-3" />
              {canAutoLoadSkuCogs ? (
                <>
                  Tự động nạp giá vốn SKU đã lưu của{" "}
                  <strong>{selectedShop.name}</strong> &amp; gắn lịch sử vào
                  shop này.
                </>
              ) : (
                <>
                  Gắn kỳ đối soát vào <strong>{selectedShop.name}</strong>{" "}
                  (Nâng cấp Pro để tự động nạp &amp; lưu Giá vốn SKU Cloud).
                </>
              )}
            </p>
          )}
        </div>
      ) : shopsLoading ? (
        <div className="mb-5 flex h-[54px] items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <Store className="h-3.5 w-3.5 text-slate-400" />
            <div className="h-4 w-44 animate-pulse rounded-md bg-slate-100" />
          </div>
          <div className="h-4 w-24 animate-pulse rounded-md bg-slate-100" />
        </div>
      ) : isLoggedIn ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
          <span className="flex items-center gap-2 text-slate-600">
            <Store className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              Tạo gian hàng riêng để tự nhớ{" "}
              <strong className="text-slate-900">Giá vốn SKU</strong> cho những
              kỳ sau.
            </span>
          </span>
          <Link
            href={`/dashboard?action=create-shop&platform=${selectedPlatform}`}
            className="inline-flex shrink-0 items-center gap-1 py-1.5 font-bold text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900 sm:py-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Tạo gian hàng
          </Link>
        </div>
      ) : null}

      {/* Main Upload Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        {/* Step 1: Platform Switcher */}
        <div className="mx-auto mb-5 flex max-w-sm rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onSelectPlatform("shopee")}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition sm:min-h-0 ${
              selectedPlatform === "shopee"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-orange-500" />
            Shopee Việt Nam
          </button>
          <button
            type="button"
            onClick={() => onSelectPlatform("tiktok")}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition sm:min-h-0 ${
              selectedPlatform === "tiktok"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-slate-900" />
            TikTok Shop VN
          </button>
        </div>

        {/* Step 2: Primary Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-9 text-center transition ${
            isDragging
              ? "border-emerald-500 bg-emerald-50/60"
              : "border-slate-300 bg-slate-50/40 hover:border-slate-400 hover:bg-slate-50"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={SPREADSHEET_FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              dispatchPickedFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl bg-white text-slate-700 shadow-2xs ring-1 ring-slate-200">
            <Upload className="h-6 w-6" />
          </div>
          <p className="text-sm font-bold text-slate-900 sm:text-base">
            Kéo thả {canMultiFile ? "1 hoặc nhiều " : ""}file Báo cáo Doanh thu / Quyết toán (.xlsx, .xls, .csv) vào đây
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {selectedPlatform === "shopee"
              ? "Shopee Seller Center → Tài chính → Doanh thu → Xuất file Excel"
              : "TikTok Shop Seller Center → Finance → Settlements → Export"}
          </p>
          {canMultiFile ? (
            <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
              Hỗ trợ kéo nhiều file: gộp tối đa {maxMergeFiles} file/shop
              {maxBatchFiles > 1 ? ` • chạy hàng loạt tối đa ${maxBatchFiles} shop` : ""}
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500">
              Gói Miễn phí: tối đa{" "}
              <strong className="font-semibold text-slate-700">
                {PLANS.free.monthlyOrderLimit} đơn/lần
              </strong>{" "}
              • {PLANS.free.maxShops} gian hàng • lưu {PLANS.free.maxSavedSessions}{" "}
              kỳ{" "}
              <Link
                href="/pricing"
                onClick={(e) => e.stopPropagation()}
                className="ml-1 font-semibold text-indigo-700 hover:underline"
              >
                Mở không giới hạn →
              </Link>
            </p>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Chọn file Quyết toán từ thiết bị
          </button>
        </div>

        {/* Optional Collapsible Order List Attachment (No visual clutter!) */}
        {onOrderReportSelected && (
          <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
            <input
              ref={orderReportInputRef}
              type="file"
              accept={SPREADSHEET_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                if (file) onOrderReportSelected(file);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => setShowOrderExtra((v) => !v)}
                  aria-expanded={showOrderExtra}
                  className="inline-flex items-center gap-2 text-left text-xs font-semibold text-slate-700 hover:text-slate-950"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    Tùy chọn: Kẹp thêm File Đơn hàng bắt đơn giam tiền &gt;15 ngày
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                      showOrderExtra ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <p className="mt-0.5 pl-5.5 text-[11px] text-slate-500">
                  {selectedPlatform === "shopee"
                    ? "Shopee Seller Center → Quản lý đơn hàng → Tất cả → Xuất file Excel"
                    : "TikTok Shop Seller Center → Orders → Manage Orders → Export"}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {stagedOrderReportName ? (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="max-w-40 truncate">
                      {stagedOrderReportName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOrderReportSelected(null)}
                      className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                      title="Gỡ file đơn hàng"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => orderReportInputRef.current?.click()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:border-slate-300 hover:bg-slate-50 sm:min-h-0 sm:px-2.5 sm:py-1"
                  >
                    <FilePlus2 className="h-3 w-3" />
                    Đính kèm
                  </button>
                )}
              </div>
            </div>

            {showOrderExtra && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-500">
                <p className="max-w-lg">
                  Miễn phí mọi gói — đối chiếu chéo File Đơn hàng với File Quyết
                  toán để biết tổng tiền đang chờ sàn trả &amp; bắt đơn giao
                  xong quá 15 ngày chưa giải ngân. (Có thể kẹp sau khi xem kết
                  quả).
                </p>
                <button
                  type="button"
                  onClick={handleDownloadOrderSample}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <Download className="h-3 w-3" />
                  Tải mẫu Đơn hàng
                </button>
              </div>
            )}
          </div>
        )}

        {/* Compact Collapsible Upload Notes (Style 1: 1-line collapsed by default) */}
        <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => setShowUploadTips((v) => !v)}
            aria-expanded={showUploadTips}
            className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-slate-700 hover:text-slate-950"
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="truncate sm:whitespace-normal">
                Lưu ý khi tải file lên để soi chuẩn nhất
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <span className="hidden sm:inline">4 mẹo nhanh</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                  showUploadTips ? "rotate-180" : ""
                }`}
              />
            </span>
          </button>

          {showUploadTips && (
            <div className="mt-2.5 space-y-2 border-t border-slate-200/80 pt-2.5 text-[11px] leading-relaxed text-slate-600">
              <ul className="space-y-1.5">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <strong className="text-slate-800">Chọn đúng File Quyết toán / Doanh thu:</strong>{" "}
                    tải ở mục <em>Tài chính → Doanh thu</em> (Shopee) hoặc{" "}
                    <em>Finance → Settlements</em> (TikTok). Không thả nhầm File
                    Đơn hàng vào ô chính (File Đơn hàng chỉ kẹp ở mục tùy chọn
                    ngay phía trên để soi đơn giam &gt;15 ngày).
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <strong className="text-slate-800">Giữ nguyên file gốc từ sàn:</strong>{" "}
                    hỗ trợ trực tiếp <strong>.xlsx, .xls, .csv</strong> (kể cả
                    file nhiều sheet, tối đa 25 MB / 100.000 dòng). Không cần
                    xóa cột hay định dạng lại — nếu sàn đổi tên cột, web tự mở
                    bảng <em>Sửa cột</em> trực quan.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <strong className="text-slate-800">Mẹo nhiều file &amp; tự nạp Giá vốn:</strong>{" "}
                    chọn đúng <em>Gian hàng</em> ở trên trước khi thả file để tự
                    nạp bảng giá vốn SKU cũ. Gói Pro/Agency có thể kéo thả nhiều
                    file cùng lúc để <strong>Gộp tối đa 12 file</strong> (tự lọc
                    trùng đơn) hoặc <strong>Chạy hàng loạt 5–15 shop</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <strong className="text-slate-800">Bảo mật &amp; hạn mức:</strong>{" "}
                    file được đọc <strong>100% cục bộ trên trình duyệt</strong>,
                    không lưu file gốc lên server. Bản Miễn phí soi trước tối đa{" "}
                    <strong>50 đơn/lần</strong> (Pro/Agency không giới hạn đơn).
                  </span>
                </li>
              </ul>
              <div className="pt-0.5 text-right">
                <Link
                  href="/guide"
                  className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline"
                >
                  Xem hướng dẫn chi tiết cách xuất file từ Shopee &amp; TikTok →
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Lightweight Inline Demo & Sample Download Bar */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500 sm:items-center sm:gap-2.5">
          <div className="flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-row sm:justify-center">
            <span className="inline-flex items-center gap-1 font-medium text-slate-600">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              Chưa có file? Chạy thử nhanh:
            </span>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
              <button
                type="button"
                onClick={() => onLoadSample("shopee")}
                className="inline-flex min-h-[40px] w-full items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-800 transition hover:border-slate-900 hover:bg-slate-900 hover:text-white lg:min-h-0 sm:w-auto sm:px-3 sm:py-1.5 sm:text-xs"
              >
                Demo Shopee
              </button>
              <button
                type="button"
                onClick={() => onLoadSample("tiktok")}
                className="inline-flex min-h-[40px] w-full items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-800 transition hover:border-slate-900 hover:bg-slate-900 hover:text-white lg:min-h-0 sm:w-auto sm:px-3 sm:py-1.5 sm:text-xs"
              >
                Demo TikTok Shop
              </button>
            </div>
          </div>

          <div className="flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-row sm:justify-center">
            <span className="text-[11px] font-medium text-slate-400">
              Hoặc tải file Excel mẫu:
            </span>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
              <button
                type="button"
                onClick={() => handleDownloadSampleFile("shopee")}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-orange-200 bg-orange-50 px-2 py-2 text-[11px] font-semibold text-orange-700 transition hover:border-orange-300 hover:bg-orange-100 lg:min-h-0 sm:w-auto sm:px-2.5 sm:py-1.5 sm:text-xs"
              >
                {downloadedSample === "shopee" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>Đã tải mẫu Shopee!</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span>Tải mẫu Shopee</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSampleFile("tiktok")}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 lg:min-h-0 sm:w-auto sm:px-2.5 sm:py-1.5 sm:text-xs"
              >
                {downloadedSample === "tiktok" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>Đã tải mẫu TikTok!</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Tải mẫu TikTok
                      <span className="hidden min-[410px]:inline"> Shop</span>
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Clean 6 Value Pillars (2x3 on Desktop, 3x2 on Tablet, 6x1 on Mobile) */}
      <section aria-label="Tính năng nổi bật của SoiSàn" className="mt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {HOME_VALUE_PILLARS.map((item) => (
            <div
              key={item.title}
              className="flex h-full flex-col rounded-xl border border-slate-200/80 bg-white/80 p-3.5"
            >
              <div className="mb-1 flex items-center gap-1.5 text-balance text-xs font-bold text-slate-900">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>{item.title}</span>
              </div>
              <p className="text-pretty text-[11px] leading-relaxed text-slate-500">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
