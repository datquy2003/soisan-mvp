import React from "react";
import Link from "next/link";
import {
  Mail,
  ShieldCheck,
  FileText,
  BookOpen,
  Crown,
  Globe,
  Clapperboard,
} from "lucide-react";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/site-config";
import {
  FACEBOOK_FANPAGE_URL,
  TIKTOK_CHANNEL_URL,
} from "@/lib/seo/metadata";

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-slate-600 sm:flex-row sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center sm:justify-start sm:text-left">
          <span className="font-extrabold text-slate-900">
            SoiSàn (Soi Sàn)
          </span>
          <span aria-hidden="true" className="text-slate-300">
            •
          </span>
          <span>Đối soát Excel Shopee &amp; TikTok Shop</span>
        </div>

        <nav
          aria-label="Liên kết chân trang"
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 sm:gap-y-2"
        >
          <Link
            href="/pricing"
            prefetch={false}
            className="inline-flex items-center gap-1.5 py-2 font-semibold text-slate-600 transition hover:text-slate-900 sm:py-0"
          >
            <Crown className="h-3.5 w-3.5" />
            Bảng giá
          </Link>
          <Link
            href="/guide"
            prefetch={false}
            className="inline-flex items-center gap-1.5 py-2 font-semibold text-slate-600 transition hover:text-slate-900 sm:py-0"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Hướng dẫn
          </Link>
          <Link
            href="/privacy"
            prefetch={false}
            className="inline-flex items-center gap-1.5 py-2 font-semibold text-slate-600 transition hover:text-slate-900 sm:py-0"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Chính sách bảo mật
          </Link>
          <Link
            href="/terms"
            prefetch={false}
            className="inline-flex items-center gap-1.5 py-2 font-semibold text-slate-600 transition hover:text-slate-900 sm:py-0"
          >
            <FileText className="h-3.5 w-3.5" />
            Điều khoản
          </Link>
          <a
            href={FACEBOOK_FANPAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 py-2 font-semibold text-slate-600 transition hover:text-slate-900 sm:py-0"
          >
            <Globe className="h-3.5 w-3.5" />
            Facebook
          </a>
          <a
            href={TIKTOK_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 py-2 font-semibold text-slate-600 transition hover:text-slate-900 sm:py-0"
          >
            <Clapperboard className="h-3.5 w-3.5" />
            TikTok
          </a>
          <a
            href={SUPPORT_MAILTO}
            className="inline-flex items-center gap-1.5 py-2 font-bold text-orange-700 transition hover:text-orange-800 hover:underline sm:py-0"
          >
            <Mail className="h-3.5 w-3.5" />
            {SUPPORT_EMAIL}
          </a>
        </nav>
      </div>
    </footer>
  );
}
