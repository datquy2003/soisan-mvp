import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, FileSearch, LayoutDashboard } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { buildNoIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildNoIndexMetadata(
  "Không tìm thấy trang (404)"
);

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center sm:py-24">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
          <FileSearch className="h-7 w-7" />
        </div>
        <span className="mt-5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
          Lỗi 404 • Không tìm thấy trang
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Đường dẫn này không tồn tại
        </h1>
        <p className="mt-2.5 max-w-md text-xs leading-relaxed text-slate-500 sm:text-sm">
          Trang bạn đang mở có thể đã bị xóa, phiên đối soát không còn tồn tại
          hoặc địa chỉ URL bị nhập thiếu.
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Về trang Soi file ngay
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            Mở Lịch sử &amp; Shop
          </Link>
        </div>
      </main>
    </div>
  );
}
