"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, FileSearch, LayoutDashboard } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useLocale } from "@/components/LocaleProvider";

export function NotFoundClient() {
  const { t } = useLocale();

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center sm:py-24">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
          <FileSearch className="h-7 w-7" />
        </div>
        <span className="mt-5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
          {t.auth.notFoundBadge}
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          {t.auth.notFoundTitle}
        </h1>
        <p className="mt-2.5 max-w-md text-xs leading-relaxed text-slate-500 sm:text-sm">
          {t.auth.notFoundDesc}
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.auth.notFoundHomeBtn}
          </Link>
          <Link
            href="/dashboard"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            {t.auth.notFoundDashboardBtn}
          </Link>
        </div>
      </main>
    </div>
  );
}
