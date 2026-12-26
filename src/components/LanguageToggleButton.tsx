"use client";

import React from "react";
import { Globe } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";

/**
 * Compact VI / EN locale switch placed alongside ThemeToggleButton in AppHeader.
 * Uses `<button type="button">` so it never intercepts or triggers NavigationProgress.
 */
export function LanguageToggleButton({
  disabled = false,
}: {
  disabled?: boolean;
} = {}) {
  const { locale, t, toggleLocale } = useLocale();
  const isEn = locale === "en";

  return (
    <button
      type="button"
      disabled={disabled}
      tabIndex={disabled ? -1 : undefined}
      onClick={() => {
        if (disabled) return;
        toggleLocale();
      }}
      aria-label={isEn ? t.common.switchToVietnamese : t.common.switchToEnglish}
      title={isEn ? t.common.switchToVietnamese : t.common.switchToEnglish}
      data-locale-toggle={locale}
      className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-extrabold tracking-wide text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 sm:px-2.5"
    >
      <Globe className="hidden h-3.5 w-3.5 shrink-0 text-slate-500 sm:block" aria-hidden="true" />
      <span>{isEn ? "EN" : "VI"}</span>
    </button>
  );
}
