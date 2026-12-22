"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  buildGsiRenderOptions,
  createGoogleNoncePair,
  GOOGLE_GSI_SCRIPT_SRC,
  resolveGoogleClientId,
} from "@/lib/auth/google-gsi";

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
}

interface GoogleIdInitializeConfig {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  nonce?: string;
  ux_mode?: "popup" | "redirect";
  context?: "signin" | "signup" | "use";
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
  itp_support?: boolean;
  use_fedcm_for_prompt?: boolean;
}

interface GoogleRenderButtonConfig {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number;
  locale?: string;
}

interface GoogleAccountsId {
  initialize: (config: GoogleIdInitializeConfig) => void;
  renderButton: (parent: HTMLElement, options: GoogleRenderButtonConfig) => void;
  cancel: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

function GoogleLogoSvg() {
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

let gsiScriptPromise: Promise<boolean> | null = null;

function loadGoogleGsiScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_GSI_SCRIPT_SRC}"]`
    );

    const finish = (ok: boolean) => {
      if (!ok) {
        gsiScriptPromise = null;
      }
      resolve(ok);
    };

    const timer = window.setTimeout(() => {
      finish(Boolean(window.google?.accounts?.id));
    }, 6000);

    if (existing) {
      if (window.google?.accounts?.id) {
        window.clearTimeout(timer);
        finish(true);
        return;
      }
      existing.addEventListener(
        "load",
        () => {
          window.clearTimeout(timer);
          finish(Boolean(window.google?.accounts?.id));
        },
        { once: true }
      );
      existing.addEventListener(
        "error",
        () => {
          window.clearTimeout(timer);
          finish(false);
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.src = GOOGLE_GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      window.clearTimeout(timer);
      finish(Boolean(window.google?.accounts?.id));
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      finish(false);
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

export interface GoogleSignInButtonProps {
  mode: "login" | "signup";
  disabled: boolean;
  loading: boolean;
  resetNonceKey: number;
  highlight?: boolean;
  onCredential: (credential: string, rawNonce: string) => void | Promise<void>;
  onFallbackOAuth: () => void | Promise<void>;
}

/**
 * Official Google Identity Services button backed by Supabase signInWithIdToken.
 * Authenticates directly on the site's custom domain (soisan.io.vn) without
 * redirecting users through <project-ref>.supabase.co.
 *
 * Pre-renders both Light ("outline") and Dark ("filled_black") button variants
 * after a single initialize() call and switches visibility with CSS so toggling
 * Dark Mode never tears down live Google iframes mid-message.
 */
export function GoogleSignInButton({
  mode,
  disabled,
  loading,
  resetNonceKey,
  highlight = false,
  onCredential,
  onFallbackOAuth,
}: GoogleSignInButtonProps) {
  const clientId = resolveGoogleClientId(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
  );

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const lightMountRef = useRef<HTMLDivElement | null>(null);
  const darkMountRef = useRef<HTMLDivElement | null>(null);
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  const [gsiState, setGsiState] = useState<"idle" | "ready" | "fallback">(
    () => (clientId ? "idle" : "fallback")
  );
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const [isDark, setIsDark] = useState<boolean>(false);

  // Track dark mode changes on <html class="dark">
  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains("dark"));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // Measure container width and only update on meaningful layout bucket changes (>= 24px)
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const measure = () => {
      const next = Math.floor(el.clientWidth);
      if (next <= 0) return;
      setContainerWidth((prev) => {
        if (prev === null) return next;
        return Math.abs(prev - next) >= 24 ? next : prev;
      });
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load Google GIS script once when clientId is configured
  useEffect(() => {
    if (!clientId || disabled) return;
    let cancelled = false;

    void loadGoogleGsiScript().then((loaded) => {
      if (cancelled) return;
      setGsiState(loaded ? "ready" : "fallback");
    });

    return () => {
      cancelled = true;
    };
  }, [clientId, disabled]);

  // Initialize GIS with a fresh SHA-256 nonce and render both Light & Dark buttons once per config.
  // Deliberately omits `isDark` so Dark Mode toggling only swaps CSS visibility (0 iframe teardown errors).
  useEffect(() => {
    if (
      gsiState !== "ready" ||
      !clientId ||
      disabled ||
      containerWidth === null
    ) {
      return;
    }
    const gsi = window.google?.accounts?.id;
    if (!gsi) return;

    let cancelled = false;

    void createGoogleNoncePair()
      .then(({ rawNonce, hashedNonce }) => {
        if (cancelled || !lightMountRef.current || !darkMountRef.current) {
          return;
        }

        gsi.initialize({
          client_id: clientId,
          nonce: hashedNonce,
          ux_mode: "popup",
          context: mode === "signup" ? "signup" : "signin",
          auto_select: false,
          cancel_on_tap_outside: true,
          itp_support: true,
          use_fedcm_for_prompt: false,
          callback: (response: GoogleCredentialResponse) => {
            if (!response.credential) return;
            void onCredentialRef.current(response.credential, rawNonce);
          },
        });

        lightMountRef.current.replaceChildren();
        darkMountRef.current.replaceChildren();

        gsi.renderButton(
          lightMountRef.current,
          buildGsiRenderOptions(containerWidth, mode, false)
        );
        gsi.renderButton(
          darkMountRef.current,
          buildGsiRenderOptions(containerWidth, mode, true)
        );
      })
      .catch(() => {
        if (!cancelled) {
          setGsiState("fallback");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [gsiState, clientId, disabled, mode, containerWidth, resetNonceKey]);

  // Fallback native button (when NEXT_PUBLIC_GOOGLE_CLIENT_ID is unset or GIS script blocked)
  if (!clientId || gsiState === "fallback") {
    return (
      <div ref={wrapperRef} className="w-full">
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void onFallbackOAuth()}
          className={`flex w-full items-center justify-center gap-2.5 rounded-xl border-2 border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-55 ${
            highlight ? "ring-2 ring-indigo-500 ring-offset-2" : ""
          }`}
        >
          <GoogleLogoSvg />
          <span>
            {loading
              ? "Đang chuyển sang Google..."
              : mode === "login"
                ? "Tiếp tục nhanh bằng Google (Gmail)"
                : "Đăng ký nhanh 1 chạm bằng Google"}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      className={`relative w-full overflow-hidden rounded-xl transition ${
        highlight ? "ring-2 ring-indigo-500 ring-offset-2" : ""
      }`}
    >
      <div
        className={`flex min-h-[44px] w-full items-center justify-center ${
          loading || disabled ? "pointer-events-none opacity-55" : ""
        }`}
      >
        {gsiState === "idle" && (
          <div className="flex h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
            <GoogleLogoSvg />
            <span>Đang tải nút đăng nhập Google...</span>
          </div>
        )}

        <div
          ref={lightMountRef}
          aria-hidden={isDark}
          className={
            gsiState === "ready" && !isDark
              ? "flex w-full items-center justify-center"
              : "hidden"
          }
        />
        <div
          ref={darkMountRef}
          aria-hidden={!isDark}
          className={
            gsiState === "ready" && isDark
              ? "flex w-full items-center justify-center"
              : "hidden"
          }
        />
      </div>

      {loading && (
        <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-white/95 text-xs font-bold text-slate-800 backdrop-blur-[1px]">
          Đang xác thực tài khoản Google...
        </div>
      )}
    </div>
  );
}
