"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertOctagon,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Download,
  FileSpreadsheet,
  FileWarning,
  HelpCircle,
  Layers,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Upload,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useLocale } from "@/components/LocaleProvider";
import {
  getGuideBundle,
  searchGuideContent,
  type GuideTabId,
} from "@/lib/guide/guide-content";
import { FIRST_TIME_ONE_MONTH_DISCOUNT_PCT } from "@/lib/payments/vietqr";
import type { FlagSeverity } from "@/lib/reconcile/types";

const STEP_META = [
  { icon: Upload, badgeCls: "bg-slate-900 text-white" },
  { icon: Package, badgeCls: "bg-indigo-600 text-white" },
  { icon: FileWarning, badgeCls: "bg-emerald-600 text-white" },
] as const;

const SEVERITY_BADGE_CLS: Record<FlagSeverity, string> = {
  critical: "border-rose-200 bg-rose-50 text-rose-700",
  high: "border-orange-200 bg-orange-50 text-orange-700",
  medium: "border-amber-200 bg-amber-50 text-amber-800",
  info: "border-sky-200 bg-sky-50 text-sky-700",
};

const TIER_BADGE_CLS: Record<"all" | "pro_agency" | "agency_only", string> = {
  all: "border-emerald-200 bg-emerald-50 text-emerald-700",
  pro_agency: "border-amber-200 bg-amber-50 text-amber-800",
  agency_only: "border-purple-200 bg-purple-50 text-purple-800",
};

export default function UserGuidePage() {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const bundle = useMemo(() => getGuideBundle(locale), [locale]);
  const [activeTab, setActiveTab] = useState<GuideTabId>("start");
  const [search, setSearch] = useState("");
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    "faq-privacy": true,
  });

  const trimmedQuery = search.trim();
  const isSearching = trimmedQuery.length > 0;

  const searchResults = useMemo(
    () => searchGuideContent(trimmedQuery, locale),
    [trimmedQuery, locale]
  );

  const activeTabIndex = bundle.tabs.findIndex((t) => t.id === activeTab);
  const activeTabDef = bundle.tabs[activeTabIndex] ?? bundle.tabs[0];
  const prevTab = activeTabIndex > 0 ? bundle.tabs[activeTabIndex - 1] : null;
  const nextTab =
    activeTabIndex < bundle.tabs.length - 1
      ? bundle.tabs[activeTabIndex + 1]
      : null;

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const switchTab = (next: GuideTabId) => {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div
      data-soisan-route="/guide"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />

      <main className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 sm:pt-8">
        {/* Clean Compact Hero + Search + 5 Focused Tabs */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div className="min-w-0">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-0.5 text-xs font-extrabold text-indigo-800">
                <BookOpen className="h-3.5 w-3.5" />
                {isEn ? "SoiSàn User Guide" : "Hướng dẫn sử dụng SoiSàn"}
              </div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                {isEn
                  ? "Clear, topic-focused guide — start auditing in 30s"
                  : "Dễ đọc, gọn theo từng chủ đề — làm được ngay"}
              </h1>
              <p className="mt-1 text-xs text-slate-600 sm:text-sm">
                {isEn
                  ? "Pick any topic below or type a keyword to search across all 5 handbook sections."
                  : "Chọn đúng mục bạn cần bên dưới hoặc gõ từ khóa để tra cứu xuyên suốt toàn bộ sổ tay."}
              </p>
            </div>

            <Link
              href="/"
              prefetch={false}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-slate-800"
            >
              <Sparkles className="h-4 w-4 text-amber-400" />
              {isEn ? "Open Audit Tool" : "Mở trang Soi file"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Search Input */}
          <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4">
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={isEn ? "Search SoiSàn guide" : "Tìm kiếm hướng dẫn SoiSàn"}
                placeholder={
                  isEn
                    ? "Search anything: claim deadline, break-even, 15 days, prorated, merge files, white-label..."
                    : "Tìm nhanh bất kỳ mục nào: đua hạn 7 ngày, hòa vốn, Zalo, 15 ngày, bù trừ, gộp file..."
                }
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-9 text-xs font-medium text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-sm"
              />
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label={isEn ? "Clear search" : "Xóa từ khóa tìm kiếm"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* 5 Focused Section Tabs (hidden highlight while global search is active) */}
            <div
              role="tablist"
              aria-label={isEn ? "Guide categories" : "Danh mục hướng dẫn"}
              className="flex flex-wrap gap-1.5"
            >
              {bundle.tabs.map((t) => {
                const isSelected = !isSearching && activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSearch("");
                      setActiveTab(t.id);
                    }}
                    className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                      isSelected
                        ? "bg-slate-900 text-white shadow-xs"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {t.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ================================================================
            GLOBAL CROSS-TAB SEARCH MODE
           ================================================================ */}
        {isSearching ? (
          <section className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-950">
              <span>
                {isEn ? (
                  <>
                    Found <strong>{searchResults.totalCount}</strong> result(s) for{" "}
                    <strong>&ldquo;{trimmedQuery}&rdquo;</strong> across all 5 guide sections.
                  </>
                ) : (
                  <>
                    Tìm thấy <strong>{searchResults.totalCount}</strong> kết quả cho từ khóa{" "}
                    <strong>&ldquo;{trimmedQuery}&rdquo;</strong> trên toàn bộ 5 mục hướng dẫn.
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() => setSearch("")}
                className="font-bold text-indigo-700 underline hover:text-indigo-900"
              >
                {isEn ? "Back to Tab View" : "Quay lại xem theo từng Tab"}
              </button>
            </div>

            {searchResults.totalCount === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-600">
                {isEn ? (
                  <>
                    No topics matched <strong>&ldquo;{trimmedQuery}&rdquo;</strong>. Try shorter keywords like{" "}
                    <strong>COGS</strong>, <strong>break-even</strong>, <strong>15 days</strong>,{" "}
                    <strong>prorated</strong>, or <strong>claim</strong>.
                  </>
                ) : (
                  <>
                    Không tìm thấy mục nào khớp <strong>&ldquo;{trimmedQuery}&rdquo;</strong>. Thử từ khóa ngắn hơn như{" "}
                    <strong>giá vốn</strong>, <strong>hòa vốn</strong>, <strong>15 ngày</strong>,{" "}
                    <strong>bù trừ</strong> hoặc <strong>Zalo</strong>.
                  </>
                )}
              </div>
            ) : (
              <>
                {searchResults.steps.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `1. Quick Start (${searchResults.steps.length})`
                        : `1. Bắt đầu nhanh (${searchResults.steps.length})`}
                    </h2>
                    <div className="grid gap-3 md:grid-cols-3">
                      {searchResults.steps.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                        >
                          <span className="inline-block rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                            {isEn ? `Step ${s.stepNumber}` : `Bước ${s.stepNumber}`}
                          </span>
                          <h3 className="mt-2 text-sm font-extrabold text-slate-900">
                            {s.title}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600">
                            {s.summary}
                          </p>
                          <p className="mt-2 rounded-lg bg-slate-50 p-2 text-[11px] font-medium text-slate-700">
                            {isEn ? "Tip:" : "Mẹo:"} {s.tip}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.multiFileModes.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `Multi-File Upload Modes (${searchResults.multiFileModes.length})`
                        : `Tải nhiều file cùng lúc (${searchResults.multiFileModes.length})`}
                    </h2>
                    <div className="grid gap-3 md:grid-cols-2">
                      {searchResults.multiFileModes.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-extrabold text-slate-900">
                              {m.title}
                            </h3>
                            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                              {m.limitText}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{m.whenToUse}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.platforms.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `2. Export Platform Files (${searchResults.platforms.length})`
                        : `2. Cách lấy file từ Sàn (${searchResults.platforms.length})`}
                    </h2>
                    <div className="grid gap-3 md:grid-cols-2">
                      {searchResults.platforms.map((p) => (
                        <div
                          key={p.id}
                          className={`rounded-2xl border bg-white p-4 shadow-2xs ${p.borderCls}`}
                        >
                          <span
                            className={`inline-block rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${p.badgeCls}`}
                          >
                            {p.platform}
                          </span>
                          <div className="mt-2.5 space-y-2 text-xs">
                            <div>
                              <div className="font-bold text-emerald-800">
                                {p.requiredTitle}
                              </div>
                              <div className="mt-0.5 text-slate-700">
                                {p.requiredPathSteps.join(" → ")}
                              </div>
                            </div>
                            <div>
                              <div className="font-bold text-indigo-800">
                                {p.optionalTitle}
                              </div>
                              <div className="mt-0.5 text-slate-700">
                                {p.optionalPathSteps.join(" → ")}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.reportTabs.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `3. 5 Report Tabs (${searchResults.reportTabs.length})`
                        : `3. 5 Tab báo cáo (${searchResults.reportTabs.length})`}
                    </h2>
                    <div className="grid gap-3 md:grid-cols-2">
                      {searchResults.reportTabs.map((t) => (
                        <div
                          key={t.tabNumber}
                          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                        >
                          <div className="text-xs font-extrabold text-indigo-700">
                            Tab {t.tabNumber} • {t.name}
                          </div>
                          <p className="mt-1 text-xs font-semibold text-slate-900">
                            {t.goal}
                          </p>
                          <ul className="mt-2 space-y-1 text-xs text-slate-600">
                            {t.highlights.map((h) => (
                              <li key={h}>• {h}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.redFlags.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `7 Red Flag Rules (${searchResults.redFlags.length})`
                        : `7 Luật Cờ Đỏ (${searchResults.redFlags.length})`}
                    </h2>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {searchResults.redFlags.map((r) => (
                        <div
                          key={r.code}
                          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-extrabold text-slate-900 sm:text-sm">
                              {r.title}
                            </h3>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${SEVERITY_BADGE_CLS[r.severity]}`}
                            >
                              {r.severityLabel}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{r.meaning}</p>
                          <p className="mt-1.5 text-[11px] font-semibold text-indigo-700">
                            {isEn ? "Action:" : "Cách xử lý:"} {r.action}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.proTools.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `4. Pro & Agency Tools (${searchResults.proTools.length})`
                        : `4. Công cụ Pro & Agency (${searchResults.proTools.length})`}
                    </h2>
                    <div className="grid gap-3 md:grid-cols-2">
                      {searchResults.proTools.map((tool) => (
                        <div
                          key={tool.id}
                          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                        >
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-bold ${TIER_BADGE_CLS[tool.tierKey ?? "all"]}`}
                          >
                            {tool.tierBadge}
                          </span>
                          <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">
                            {tool.title}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600">
                            {tool.summary}
                          </p>
                          <p className="mt-1.5 text-[11px] font-semibold text-indigo-700">
                            {isEn ? "How to use:" : "Thao tác:"} {tool.howToUse}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.faqs.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                      {isEn
                        ? `5. FAQ (${searchResults.faqs.length})`
                        : `5. Hỏi đáp (${searchResults.faqs.length})`}
                    </h2>
                    <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-2xs">
                      {searchResults.faqs.map((item) => (
                        <div key={item.id} className="p-4">
                          <div className="text-xs font-extrabold text-slate-900 sm:text-sm">
                            {item.q}
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                            {item.a}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        ) : (
          /* ================================================================
             FOCUSED 5-TAB MODE (CLEAN, BREATHABLE, ZERO CLUTTER)
             ================================================================ */
          <section key={activeTab} className="soisan-tab-enter mt-6 space-y-6">
            {/* Active Section Title Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                  {activeTabDef.label}
                </h2>
                <p className="text-xs text-slate-500">{activeTabDef.subtitle}</p>
              </div>
              <span className="rounded-full bg-slate-200/70 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                {isEn
                  ? `Section ${activeTabIndex + 1} / ${bundle.tabs.length}`
                  : `Mục ${activeTabIndex + 1} / ${bundle.tabs.length}`}
              </span>
            </div>

            {/* TAB 1: QUICK START */}
            {activeTab === "start" && (
              <div className="space-y-6">
                {/* 3 Clean Steps */}
                <div className="grid gap-4 md:grid-cols-3">
                  {bundle.quickSteps.map((s, idx) => {
                    const meta = STEP_META[idx] ?? STEP_META[0];
                    const Icon = meta.icon;
                    return (
                      <div
                        key={s.id}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                      >
                        <div>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-extrabold ${meta.badgeCls}`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            {isEn ? `Step ${s.stepNumber}` : `Bước ${s.stepNumber}`}
                          </span>
                          <h3 className="mt-3 text-sm font-extrabold text-slate-900">
                            {s.title}
                          </h3>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                            {s.summary}
                          </p>
                        </div>
                        <div className="mt-4 rounded-xl bg-slate-50 p-3 text-[11px] font-medium leading-relaxed text-slate-700">
                          <strong className="text-slate-900">
                            {isEn ? "Tip:" : "Mẹo:"}
                          </strong>{" "}
                          {s.tip}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Merge vs Batch Multi-File Comparison */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="mb-3 flex items-center gap-2">
                    <Layers className="h-4 w-4 text-indigo-600" />
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {isEn
                        ? "When to use Merge vs Multi-Shop Batch?"
                        : "Khi nào dùng Gộp nhiều file (Merge) vs Chạy nhiều shop (Batch)?"}
                    </h3>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    {bundle.multiFileModes.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900">
                            {m.title}
                          </span>
                          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-800">
                            {m.limitText}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-600">
                          {m.whenToUse}
                        </p>
                        <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                          {m.highlights.map((h) => (
                            <li key={h} className="flex items-start gap-1.5">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              <span>{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Demo Callout */}
                <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-emerald-50 p-5 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                      <Store className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {isEn
                          ? "Don't have an Excel file on hand yet?"
                          : "Chưa có sẵn file Excel trên máy?"}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {isEn ? (
                          <>
                            Head back to the home page and click{" "}
                            <strong>&ldquo;Demo Shopee&rdquo;</strong> or{" "}
                            <strong>&ldquo;Demo TikTok Shop&rdquo;</strong> to explore all 5 Tabs immediately!
                          </>
                        ) : (
                          <>
                            Quay lại trang chủ bấm{" "}
                            <strong>&ldquo;Demo Shopee&rdquo;</strong> hoặc{" "}
                            <strong>&ldquo;Demo TikTok Shop&rdquo;</strong> để xem trước đủ 5 Tab và thử bấm mọi tính năng ngay!
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/"
                    prefetch={false}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-indigo-700"
                  >
                    {isEn ? "Run Demo Now" : "Chạy Demo ngay"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            )}

            {/* TAB 2: EXPORT FILES FROM PLATFORMS */}
            {activeTab === "export" && (
              <div className="space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  {bundle.platforms.map((p) => (
                    <div
                      key={p.id}
                      className={`rounded-2xl border bg-white p-5 shadow-xs ${p.borderCls}`}
                    >
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`rounded-lg px-3 py-1 text-xs font-extrabold ${p.badgeCls}`}
                        >
                          {p.platform}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void import("@/lib/samples/generator").then((m) =>
                                m.downloadSampleExcel(p.id)
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            <Download className="h-3 w-3 text-emerald-600" />
                            {isEn ? "Settlement Sample" : "Mẫu Quyết toán"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void import("@/lib/samples/generator").then((m) =>
                                m.downloadSampleOrderReportExcel(p.id)
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            <Download className="h-3 w-3 text-indigo-600" />
                            {isEn ? "Order List Sample" : "Mẫu Đơn hàng"}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-3.5">
                        {/* Required Settlement File */}
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                          <div className="text-xs font-extrabold text-emerald-950">
                            {p.requiredTitle}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] font-semibold text-slate-800">
                            {p.requiredPathSteps.map((step, i) => (
                              <React.Fragment key={step}>
                                <span className="rounded-md bg-white px-2 py-0.5 shadow-2xs">
                                  {step}
                                </span>
                                {i < p.requiredPathSteps.length - 1 && (
                                  <ChevronRight className="h-3 w-3 text-emerald-600" />
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                          <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                            {p.requiredFileHint}
                          </p>
                        </div>

                        {/* Optional Order List File */}
                        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                            <Clock className="h-3.5 w-3.5 text-indigo-600" />
                            {p.optionalTitle}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] font-semibold text-slate-800">
                            {p.optionalPathSteps.map((step, i) => (
                              <React.Fragment key={step}>
                                <span className="rounded-md bg-white px-2 py-0.5 shadow-2xs">
                                  {step}
                                </span>
                                {i < p.optionalPathSteps.length - 1 && (
                                  <ChevronRight className="h-3 w-3 text-indigo-600" />
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                          <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                            {p.optionalFileHint}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* SKU COGS Template + Mistake-Avoidance Tip */}
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-start gap-2.5">
                      <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          {isEn ? "SKU COGS Template (2 columns)" : "File Mẫu Giá vốn SKU (2 cột)"}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {isEn ? (
                            <>
                              Fill in <strong>SKU</strong> and <strong>COGS</strong> columns then bulk-import once in Tab 2 or your Shop page.
                            </>
                          ) : (
                            <>
                              Điền cột <strong>Mã SKU</strong> và <strong>Giá vốn</strong> rồi Import 1 lần ở Tab 2 hoặc trang Gian hàng.
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void import("@/lib/samples/generator").then((m) =>
                          m.downloadSampleSkuCogsExcel()
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-600" />
                      {isEn ? "Download" : "Tải mẫu"}
                    </button>
                  </div>

                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-950">
                    <div className="font-extrabold">
                      {isEn
                        ? "Avoid mixing up Order List vs Settlement Report:"
                        : "Lưu ý tránh nhầm File Đơn hàng với File Quyết toán:"}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed">
                      {isEn ? (
                        <>
                          <strong>Settlement Report</strong> is under <em>Finance / Income</em> (includes all fees &amp; net wallet payout) — drop it into the main box. <strong>Order List</strong> is under <em>Orders</em> and is attached optionally in Tab 1 to detect orders held &gt;15 days.
                        </>
                      ) : (
                        <>
                          <strong>File Quyết toán</strong> nằm trong mục <em>Tài chính / Doanh thu</em> (chứa đủ phí sàn &amp; tiền thực nhận về ví) — thả vào ô chính. <strong>File Đơn hàng</strong> nằm ở <em>Quản lý đơn hàng</em> chỉ dùng kẹp thêm ở Tab 1 để soi đơn bị giam tiền &gt;15 ngày.
                        </>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: 5 REPORT TABS & 7 RED FLAG RULES */}
            {activeTab === "tabs-flags" && (
              <div className="space-y-6">
                {/* 5 Tabs in Exact Order */}
                <div className="space-y-3">
                  {bundle.reportTabs.map((t) => (
                    <div
                      key={t.tabNumber}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900 text-xs font-black text-white">
                            {t.tabNumber}
                          </span>
                          <h3 className="text-sm font-extrabold text-slate-900">
                            Tab {t.tabNumber}: {t.name}
                          </h3>
                        </div>
                        <span className="text-xs font-semibold text-indigo-700">
                          {t.goal}
                        </span>
                      </div>

                      <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-600">
                        {t.highlights.map((h) => (
                          <li key={h} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700">
                        <strong className="text-slate-900">
                          {isEn ? "Tip:" : "Gợi ý:"}
                        </strong>{" "}
                        {t.quickTip}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Exact 7 Red Flag Rules */}
                <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertOctagon className="h-4 w-4 text-rose-600" />
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {isEn
                          ? "All 7 Automated Red Flag Rules Checked Per Order"
                          : "Trọn bộ 7 Luật Cờ Đỏ tự động rà soát trên từng đơn"}
                      </h3>
                    </div>
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                      {isEn
                        ? "+ Held Unsettled Orders >15d (Free)"
                        : "+ Soi đơn giam tiền >15 ngày (Miễn phí)"}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {bundle.redFlags.map((r, idx) => (
                      <div
                        key={r.code}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-extrabold text-slate-900">
                            {idx + 1}. {r.title}
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${SEVERITY_BADGE_CLS[r.severity]}`}
                          >
                            {r.severityLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                          {r.meaning}
                        </p>
                        <p className="mt-1.5 text-[11px] font-semibold text-indigo-700">
                          → {r.action}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: PRO & AGENCY POWER TOOLS */}
            {activeTab === "pro-agency" && (
              <div className="space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  {bundle.proTools.map((tool) => (
                    <div
                      key={tool.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                    >
                      <div>
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${TIER_BADGE_CLS[tool.tierKey ?? "all"]}`}
                        >
                          {tool.tierBadge}
                        </span>
                        <h3 className="mt-2.5 text-sm font-extrabold text-slate-900">
                          {tool.title}
                        </h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                          {tool.summary}
                        </p>
                      </div>

                      <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3">
                        <div className="text-[11px] font-medium text-slate-700">
                          <strong className="text-slate-900">
                            {isEn ? "How to open:" : "Cách mở:"}
                          </strong>{" "}
                          {tool.howToUse}
                        </div>
                        <Link
                          href={tool.href}
                          prefetch={false}
                          className="inline-flex items-center gap-1 text-xs font-extrabold text-indigo-700 hover:underline"
                        >
                          {tool.ctaLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Quick Pricing CTA */}
                <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-2.5 text-xs text-amber-950">
                    <Crown className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      {isEn ? (
                        <>
                          <strong>Want to compare Free / Pro / Agency plans in detail?</strong>{" "}
                          View flexible 1 / 3 / 6 / 12-month cycles, {FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% first-month promo, and automatic prorated upgrades.
                        </>
                      ) : (
                        <>
                          <strong>Muốn so sánh chi tiết gói Free / Pro / Agency?</strong>{" "}
                          Xem bảng giá linh hoạt 1 / 3 / 6 / 12 tháng, ưu đãi giảm {FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% tháng đầu và chính sách bù trừ tự động.
                        </>
                      )}
                    </div>
                  </div>
                  <Link
                    href="/pricing"
                    prefetch={false}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    {isEn ? "View Pricing" : "Xem Bảng giá"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            )}

            {/* TAB 5: GROUPED ACCORDION FAQ */}
            {activeTab === "faq" && (
              <div className="space-y-5">
                {bundle.faqGroups.map((group) => (
                  <div
                    key={group.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                  >
                    <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-5 py-3">
                      {group.id === "security" ? (
                        <ShieldCheck className="h-4 w-4 text-emerald-600" />
                      ) : group.id === "billing" ? (
                        <Crown className="h-4 w-4 text-amber-600" />
                      ) : (
                        <HelpCircle className="h-4 w-4 text-indigo-600" />
                      )}
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                        {group.title}
                      </h3>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {group.items.map((item) => {
                        const isOpen = Boolean(openFaqIds[item.id]);
                        return (
                          <div key={item.id}>
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-controls={`faq-panel-${item.id}`}
                              onClick={() => toggleFaq(item.id)}
                              className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50"
                            >
                              <span className="text-xs font-extrabold text-slate-900 sm:text-sm">
                                {item.q}
                              </span>
                              <ChevronDown
                                className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                                  isOpen ? "rotate-180 text-slate-900" : ""
                                }`}
                              />
                            </button>
                            {isOpen && (
                              <div
                                id={`faq-panel-${item.id}`}
                                className="px-5 pb-4 text-xs leading-relaxed text-slate-600"
                              >
                                {item.a}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Smooth Next / Prev Step Footer Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
              {prevTab ? (
                <button
                  type="button"
                  onClick={() => switchTab(prevTab.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {prevTab.shortLabel}
                </button>
              ) : (
                <span />
              )}

              {nextTab ? (
                <button
                  type="button"
                  onClick={() => switchTab(nextTab.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  {isEn ? `Next: ${nextTab.shortLabel}` : `Tiếp theo: ${nextTab.shortLabel}`}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <Link
                  href="/"
                  prefetch={false}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  {isEn ? "Start Auditing Now" : "Bắt đầu soi file ngay"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
