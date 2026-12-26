"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { getGoogleButtonLabel } from "@/lib/auth/google-gsi";
import { useLocale } from "@/components/LocaleProvider";

export function GoogleLogoSvg() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export interface GoogleSignInButtonProps {
  mode: "login" | "signup";
  disabled: boolean;
  loading: boolean;
  onClick: () => void | Promise<void>;
}

/**
 * 100% native styled Google Auth button:
 * - Renders cleanly in both Light & Dark Mode with zero opaque Google iframe borders/corners.
 * - Never auto-personalizes with the user's Chrome profile name/avatar.
 * - Instant zero-flicker label switch between Login and Signup tabs.
 */
export function GoogleSignInButton({
  mode,
  disabled,
  loading,
  onClick,
}: GoogleSignInButtonProps) {
  const { locale } = useLocale();
  const label = getGoogleButtonLabel(mode, locale);

  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={() => void onClick()}
      className="google-auth-btn flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border px-4 text-sm font-bold shadow-2xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 disabled:cursor-not-allowed disabled:opacity-55"
    >
      {loading ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <GoogleLogoSvg />
      )}
      <span>
        {loading
          ? locale === "en"
            ? "Redirecting to Google..."
            : "Đang chuyển sang Google..."
          : label}
      </span>
    </button>
  );
}
