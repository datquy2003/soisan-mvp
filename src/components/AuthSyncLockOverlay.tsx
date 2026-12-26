"use client";

import React, { useEffect } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";

export interface AuthSyncLockOverlayProps {
  active: boolean;
  /** "modal" shows a frosted full-viewport card; "shield" transparently absorbs clicks/keys during quick form submission */
  variant?: "modal" | "shield";
  title?: string;
  description?: string;
}

/**
 * Full-viewport interaction lock while authentication / account sync is in progress.
 * Prevents accidental clicks or keyboard navigation into Header (Logo, nav tabs,
 * Light/Dark toggle, Login button) and Footer links until sync completes or errors.
 */
export function AuthSyncLockOverlay({
  active,
  variant = "modal",
  title,
  description,
}: AuthSyncLockOverlayProps) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const resolvedTitle =
    title ?? (isEn ? "Syncing account..." : "Đang đồng bộ tài khoản...");
  const resolvedDescription =
    description ??
    (isEn
      ? "Please wait a moment and stay on this page while SoiSàn completes authentication."
      : "Vui lòng chờ giây lát và không rời trang để SoiSàn hoàn tất xác thực.");

  useEffect(() => {
    if (!active) return;

    const prevOverflow = document.body.style.overflow;
    if (variant === "modal") {
      document.body.style.overflow = "hidden";
    }

    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && typeof activeEl.blur === "function") {
      activeEl.blur();
    }

    const blockKeyboard = (e: KeyboardEvent) => {
      if (
        e.key === "Tab" ||
        e.key === "Enter" ||
        e.key === " " ||
        e.key === "Escape"
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", blockKeyboard, true);
    return () => {
      window.removeEventListener("keydown", blockKeyboard, true);
      if (variant === "modal") {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [active, variant]);

  if (!active) return null;

  if (variant === "shield") {
    return (
      <div
        aria-busy="true"
        data-auth-sync-lock="shield"
        className="fixed inset-0 z-[100] cursor-wait select-none bg-transparent"
      />
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-busy="true"
      aria-label={resolvedTitle}
      data-auth-sync-lock="modal"
      className="fixed inset-0 z-[100] flex cursor-wait select-none items-center justify-center bg-slate-50/90 px-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <div className="inline-flex items-center justify-center gap-2 text-sm font-extrabold text-slate-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-600" />
          <span>{resolvedTitle}</span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          {resolvedDescription}
        </p>
      </div>
    </div>
  );
}
