"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  getActiveTheme,
  readStoredTheme,
  setAppTheme,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from "@/lib/theme/theme-manager";
import { useLocale } from "@/components/LocaleProvider";

export function ThemeToggleButton({
  disabled = false,
}: {
  disabled?: boolean;
} = {}) {
  const { t } = useLocale();
  const [mounted, setMounted] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("light");

  useEffect(() => {
    setMounted(true);
    setTheme(getActiveTheme());

    const handleThemeEvent = (e: Event) => {
      const custom = e as CustomEvent<ThemeMode>;
      if (custom.detail === "dark" || custom.detail === "light") {
        setTheme(custom.detail);
      } else {
        setTheme(getActiveTheme());
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        const next = readStoredTheme();
        setAppTheme(next);
        setTheme(next);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const isDark = mounted && theme === "dark";

  const handleToggle = () => {
    if (disabled) return;
    const next: ThemeMode = isDark ? "light" : "dark";
    setAppTheme(next);
    setTheme(next);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      tabIndex={disabled ? -1 : undefined}
      onClick={handleToggle}
      aria-pressed={isDark}
      aria-label={
        isDark ? t.common.darkModeSwitchToLight : t.common.darkModeSwitchToDark
      }
      title={isDark ? t.common.darkModeTitleLight : t.common.darkModeTitleDark}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Sun className="hidden h-4 w-4 text-amber-400 dark:block" aria-hidden="true" />
      <Moon className="block h-4 w-4 dark:hidden" aria-hidden="true" />
    </button>
  );
}
