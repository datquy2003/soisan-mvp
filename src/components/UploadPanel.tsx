"use client";

import React, { useRef, useState } from "react";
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
} from "lucide-react";
import type { Platform } from "@/lib/reconcile/types";
import {
  downloadSampleExcel,
  downloadSampleOrderReportExcel,
} from "@/lib/samples/generator";

interface UploadPanelProps {
  selectedPlatform: Platform;
  onSelectPlatform: (p: Platform) => void;
  onFileSelected: (file: File, platform: Platform) => void;
  onOrderReportSelected?: (file: File | null) => void;
  stagedOrderReportName?: string | null;
  onLoadSample: (platform: Platform) => void;
  errorMessage: string | null;
}

export function UploadPanel({
  selectedPlatform,
  onSelectPlatform,
  onFileSelected,
  onOrderReportSelected,
  stagedOrderReportName,
  onLoadSample,
  errorMessage,
}: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const orderReportInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file, selectedPlatform);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      {/* Hero */}
      <div className="mb-8 text-center">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-700">
          <ShieldCheck className="h-3.5 w-3.5" />
          100% xử lý trên trình duyệt — Không lưu file Excel gốc lên máy chủ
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
                onClick={() => downloadSampleOrderReportExcel(selectedPlatform)}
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
              Chưa có file thật? Chạy thử ngay với bộ dữ liệu mẫu v2.0 đầy đủ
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
              onClick={() => downloadSampleExcel(selectedPlatform)}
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
            title: "6 Luật Cờ Đỏ & Bắt giam tiền >15 ngày",
            desc: "Phát hiện đơn âm tiền, đơn hoàn sót phí, lệch ship, SKU bán lỗ và đơn giao xong quá 15 ngày chưa giải ngân.",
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
