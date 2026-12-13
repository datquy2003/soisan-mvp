"use client";

import React, { useRef, useState } from "react";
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
  ArrowRight,
} from "lucide-react";
import type { ShopRecord } from "@/lib/db/types";
import type { Platform } from "@/lib/reconcile/types";

interface UploadPanelProps {
  selectedPlatform: Platform;
  onSelectPlatform: (p: Platform) => void;
  shops?: ShopRecord[];
  selectedShopId?: string;
  onSelectShopId?: (shopId: string) => void;
  isLoggedIn?: boolean;
  onFileSelected: (file: File, platform: Platform) => void;
  onOrderReportSelected?: (file: File | null) => void;
  stagedOrderReportName?: string | null;
  onLoadSample: (platform: Platform) => void;
  errorMessage: string | null;
}

export function UploadPanel({
  selectedPlatform,
  onSelectPlatform,
  shops = [],
  selectedShopId = "",
  onSelectShopId,
  isLoggedIn = false,
  onFileSelected,
  onOrderReportSelected,
  stagedOrderReportName,
  onLoadSample,
  errorMessage,
}: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const orderReportInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const selectedShop = shops.find((s) => s.id === selectedShopId) ?? null;

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file, selectedPlatform);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:py-10">
      {/* Hero */}
      <div className="mb-7 text-center">
        <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            100% xử lý trên trình duyệt — Không lưu file Excel gốc lên máy chủ
          </div>
          <Link
            href="/guide"
            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Sổ tay Hướng dẫn 60 giây
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Soi file Excel <span className="text-orange-600">Shopee</span> &amp;{" "}
          <span className="text-slate-950">TikTok Shop</span> trong 30 giây
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-base text-slate-600">
          Phát hiện ngay <strong>đơn bán lỗ</strong>,{" "}
          <strong>đơn hoàn chưa trả lại phí</strong>,{" "}
          <strong>đơn giao xong quá 15 ngày bị giam tiền</strong> và xuất bảng kê{" "}
          <strong>thuế sàn khấu trừ</strong> sạch đẹp cho kế toán.
        </p>
      </div>

      {/* PROMINENT SHOP SELECTOR CARD (Right before Platform Switcher & Dropzone!) */}
      {shops.length > 0 && onSelectShopId ? (
        <div
          className={`mb-6 rounded-2xl border-2 p-4 sm:p-5 shadow-sm transition ${
            selectedShop
              ? "border-emerald-400 bg-gradient-to-r from-emerald-50/90 via-white to-emerald-50/40"
              : "border-indigo-300 bg-gradient-to-r from-indigo-50/90 via-white to-amber-50/40"
          }`}
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3.5">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ${
                  selectedShop
                    ? selectedShop.platform === "shopee"
                      ? "bg-orange-600"
                      : "bg-slate-900"
                    : "bg-indigo-600"
                }`}
              >
                <Store className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm sm:text-base font-extrabold text-slate-900">
                    Đang soi file cho gian hàng:
                  </span>
                  {selectedShop ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                      <CheckCircle2 className="h-3 w-3" />
                      ĐÃ CHỌN SHOP
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                      Đang để Dùng chung
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {selectedShop ? (
                    <>
                      Tự động nạp <strong>Bảng giá vốn SKU riêng</strong> của{" "}
                      <strong className="text-slate-900">{selectedShop.name}</strong> &amp; gắn đúng lịch sử khi lưu.
                    </>
                  ) : (
                    <>
                      Chọn đúng gian hàng bên dưới để tự nạp <strong>Giá vốn SKU đã lưu</strong> &amp; không bị lẫn báo cáo giữa các shop.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <select
                value={selectedShopId}
                onChange={(e) => onSelectShopId(e.target.value)}
                aria-label="Chọn gian hàng đối soát"
                className={`w-full sm:w-auto sm:min-w-[260px] cursor-pointer rounded-xl border-2 bg-white px-3.5 py-2.5 text-sm font-extrabold text-slate-900 shadow-xs focus:outline-none ${
                  selectedShop
                    ? "border-emerald-400 focus:border-emerald-600"
                    : "border-indigo-300 focus:border-indigo-600"
                }`}
              >
                <option value="">-- Dùng chung (Chưa chọn gian hàng) --</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.platform === "shopee" ? "🟠 Shopee: " : "⚫ TikTok: "}
                    {s.name}
                  </option>
                ))}
              </select>
              <Link
                href={`/dashboard?action=create-shop&platform=${selectedPlatform}`}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                title="Thêm hoặc quản lý gian hàng"
              >
                <Plus className="h-3.5 w-3.5" />
                Quản lý shop
              </Link>
            </div>
          </div>

          {/* Instant 1-Click Shop Chips (for ultra-fast switching without opening dropdown) */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Chọn nhanh 1 chạm:
            </span>
            <button
              type="button"
              onClick={() => onSelectShopId("")}
              className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                selectedShopId === ""
                  ? "border-slate-900 bg-slate-900 text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              Dùng chung
            </button>
            {shops.slice(0, 6).map((s) => {
              const active = selectedShopId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectShopId(s.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-bold transition ${
                    active
                      ? s.platform === "shopee"
                        ? "border-orange-600 bg-orange-600 text-white shadow-xs"
                        : "border-slate-900 bg-slate-900 text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      active
                        ? "bg-white"
                        : s.platform === "shopee"
                          ? "bg-orange-500"
                          : "bg-slate-800"
                    }`}
                  />
                  <span>{s.name}</span>
                  <span
                    className={`text-[10px] font-semibold ${
                      active ? "text-white/85" : "text-slate-400"
                    }`}
                  >
                    ({s.platform === "shopee" ? "Shopee" : "TikTok"})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : isLoggedIn ? (
        <div className="mb-6 flex flex-col justify-between gap-3 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/50 px-5 py-3.5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Store className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                Mẹo: Tạo Gian Hàng riêng để không phải nhập lại Giá vốn SKU mỗi kỳ
              </div>
              <p className="text-xs text-slate-600">
                Bạn chưa có gian hàng nào — tạo 1 lần để phân tách lịch sử Shopee &amp; TikTok gọn gàng.
              </p>
            </div>
          </div>
          <Link
            href={`/dashboard?action=create-shop&platform=${selectedPlatform}`}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Tạo gian hàng đầu tiên
          </Link>
        </div>
      ) : null}

      {/* Platform Switcher */}
      <div className="mx-auto mb-5 flex max-w-md rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
        <button
          type="button"
          onClick={() => onSelectPlatform("shopee")}
          className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
            selectedPlatform === "shopee"
              ? "bg-orange-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Shopee Việt Nam
        </button>
        <button
          type="button"
          onClick={() => onSelectPlatform("tiktok")}
          className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
            selectedPlatform === "tiktok"
              ? "bg-slate-900 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          TikTok Shop VN
        </button>
      </div>

      {/* Primary Upload Dropzone (Income / Settlement Report) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${
          isDragging
            ? "border-emerald-500 bg-emerald-50/70"
            : "border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/50"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFileSelected(file, selectedPlatform);
            e.target.value = "";
          }}
        />
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
          <Upload className="h-7 w-7" />
        </div>
        <p className="text-base font-semibold text-slate-900">
          Kéo thả file Báo cáo Doanh thu / Quyết toán (`.xlsx`, `.csv`) vào đây
        </p>
        <p className="mt-1.5 text-sm text-slate-500">
          {selectedPlatform === "shopee"
            ? "Kênh Người Bán Shopee → Tài chính → Doanh thu → Xuất file Excel"
            : "TikTok Shop Seller Center → Finance → Statements / Settlements → Export"}
        </p>
        <button
          type="button"
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-slate-800"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Chọn file Quyết toán từ máy tính
        </button>
      </div>

      {/* Optional Secondary Attachment: Order List Report for Unsettled & >15d Held Cross-Check */}
      {onOrderReportSelected && (
        <div className="mt-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4">
          <input
            ref={orderReportInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              if (file) onOrderReportSelected(file);
              e.target.value = "";
            }}
          />
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
                  <span>
                    Tùy chọn: Kẹp thêm File Danh sách Đơn hàng để bắt đơn giao xong &gt;15 ngày chưa về tiền
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                    MIỄN PHÍ MỌI GÓI
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Đối chiếu chéo <strong>File Đơn hàng</strong> với <strong>File Quyết toán</strong> để tính tổng tiền{" "}
                  <strong>Chờ quyết toán</strong> &amp; phát hiện đơn đã giao thành công quá 15 ngày nhưng bị sàn giam tiền. (Có thể đính kèm sau khi tải file chính).
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {stagedOrderReportName ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="max-w-44 truncate">{stagedOrderReportName}</span>
                  <button
                    type="button"
                    onClick={() => onOrderReportSelected(null)}
                    className="ml-1 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="Gỡ file đơn hàng"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => orderReportInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Đính kèm File Đơn hàng
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void import("@/lib/samples/generator").then((m) =>
                    m.downloadSampleOrderReportExcel(selectedPlatform)
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                <Download className="h-3 w-3" />
                Mẫu Đơn hàng
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Instant Demo Section */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-amber-500" />
              Chưa có file thật? Chạy thử ngay với bộ dữ liệu mẫu đầy đủ
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Tích hợp sẵn: Đơn hoàn sót phí, đơn bán lỗ ngày Sale, khoản đền bù/phạt ngoài đơn &amp; đơn giao xong quá 15 ngày bị giam tiền.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onLoadSample("shopee")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100"
            >
              Demo Shopee Đầy Đủ
            </button>
            <button
              type="button"
              onClick={() => onLoadSample("tiktok")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
            >
              Demo TikTok Shop Đầy Đủ
            </button>
            <button
              type="button"
              onClick={() =>
                void import("@/lib/samples/generator").then((m) =>
                  m.downloadSampleExcel(selectedPlatform)
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Tải file .xlsx mẫu
            </button>
          </div>
        </div>
      </div>

      {/* 3 Value Pillars */}
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {[
          {
            title: "7 Luật Cờ Đỏ & Bắt giam tiền >15 ngày",
            desc: "Phát hiện đơn âm tiền, lệch tiền sàn trả, đơn hoàn sót phí, lệch ship, SKU bán lỗ và đơn giao xong quá 15 ngày chưa giải ngân.",
          },
          {
            title: "Bóc tách từng đơn & Copy Ticket 1 chạm",
            desc: "Bấm vào bất kỳ mã đơn nào để xem thác phí dọc quen thuộc như Seller Center và copy mẫu khiếu nại gửi sàn.",
          },
          {
            title: "Biểu đồ ngày Sale & Excel 4 Sheet Kế toán",
            desc: "Soi xu hướng GMV vs Lãi ròng theo từng ngày, tách bạch Đền bù/Phạt ngoài đơn và Thuế sàn khấu trừ hộ.",
          },
        ].map((item) => (
          <div
            key={item.title}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {item.title}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">{item.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
