"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { invalidateAllClientCaches } from "@/lib/db/audit-service";
import {
  broadcastAuthSignedIn,
  hasSupabaseAuthSessionCookie,
  markCurrentTabAuthenticated,
} from "@/lib/auth/session-lifecycle";
import {
  GOOGLE_CALLBACK_PATH,
  GOOGLE_OIDC_STORAGE_KEY,
  mapGoogleIdTokenError,
  parseGoogleOidcHashFragment,
  type StoredGoogleOidcState,
  validateGoogleOidcCallback,
} from "@/lib/auth/google-gsi";
import {
  clearPendingSignupPricingNext,
  resolveSafePostLoginRedirect,
} from "@/lib/payments/pricing-intent";
import { AppHeader } from "@/components/AppHeader";
import { AuthSyncLockOverlay } from "@/components/AuthSyncLockOverlay";
import { useLocale } from "@/components/LocaleProvider";

function readAndConsumeStoredOidcState(): StoredGoogleOidcState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_OIDC_STORAGE_KEY);
    window.sessionStorage.removeItem(GOOGLE_OIDC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGoogleOidcState>;
    if (
      typeof parsed.state === "string" &&
      typeof parsed.rawNonce === "string" &&
      typeof parsed.createdAt === "number"
    ) {
      return {
        state: parsed.state,
        rawNonce: parsed.rawNonce,
        createdAt: parsed.createdAt,
        next: typeof parsed.next === "string" ? parsed.next : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function consumeGoogleOidcGateCookie(): void {
  void fetch("/api/auth/google-oidc-start", {
    method: "DELETE",
    cache: "no-store",
  }).catch(() => undefined);
}

export function GoogleCallbackClient() {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const completeGoogleSignIn = async () => {
      // Immediately consume the one-time server gate cookie so direct revisit/F5 is blocked
      consumeGoogleOidcGateCookie();

      const rawHash = window.location.hash || "";
      const rawSearch = window.location.search || "";

      // Direct URL visit with no OAuth callback fragment/query -> redirect cleanly
      if (!rawHash && !rawSearch) {
        const isSignedIn = hasSupabaseAuthSessionCookie(document.cookie ?? "");
        window.location.replace(isSignedIn ? "/dashboard" : "/login");
        return;
      }

      // Immediately scrub #id_token / error parameters from browser history
      window.history.replaceState(null, "", GOOGLE_CALLBACK_PATH);

      const parsed = rawHash
        ? parseGoogleOidcHashFragment(rawHash)
        : parseGoogleOidcHashFragment(rawSearch.replace(/^\?/, "#"));
      const stored = readAndConsumeStoredOidcState();

      const validation = validateGoogleOidcCallback({ parsed, stored, locale });
      if (!validation.ok) {
        if (validation.code === "google_cancelled") {
          window.location.replace("/login?error=google_cancelled");
          return;
        }
        if (active) {
          setErrorMessage(validation.message);
        }
        return;
      }

      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        if (active) {
          setErrorMessage(
            isEn
              ? "Supabase connection is not configured for this app."
              : "Chưa cấu hình kết nối Supabase cho ứng dụng."
          );
        }
        return;
      }

      try {
        invalidateAllClientCaches();
        const { data, error: idTokenErr } =
          await supabase.auth.signInWithIdToken({
            provider: "google",
            token: validation.idToken,
            nonce: validation.rawNonce,
          });

        if (idTokenErr) {
          throw new Error(mapGoogleIdTokenError(idTokenErr.message, locale));
        }

        if (data.user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("is_banned")
            .eq("id", data.user.id)
            .single();
          if (profile?.is_banned) {
            await supabase.auth.signOut();
            window.location.replace("/login?error=account_banned");
            return;
          }
        }

        const targetNext = resolveSafePostLoginRedirect(stored?.next);
        clearPendingSignupPricingNext();
        markCurrentTabAuthenticated();
        broadcastAuthSignedIn(targetNext);
        window.location.replace(targetNext);
      } catch (err) {
        if (active) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : isEn
                ? "Could not verify your Google account right now."
                : "Không thể xác thực tài khoản Google lúc này."
          );
        }
      }
    };

    void completeGoogleSignIn();
    return () => {
      active = false;
    };
  }, [isEn, locale]);

  const isSyncing = !errorMessage;

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader locked={isSyncing} />
      <AuthSyncLockOverlay
        active={isSyncing}
        variant="modal"
        title={
          isEn
            ? "Completing Google Sign-In..."
            : "Đang hoàn tất đăng nhập Google..."
        }
        description={
          isEn
            ? "Please wait a moment and stay on this page while SoiSàn syncs your account."
            : "Vui lòng chờ giây lát và không đóng hay chuyển trang để SoiSàn đồng bộ tài khoản của bạn."
        }
      />
      {errorMessage ? (
        <main className="mx-auto flex max-w-md items-center justify-center px-4 py-16">
          <div className="w-full rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-xs">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-extrabold text-slate-900">
              {isEn
                ? "Google Sign-In Incomplete"
                : "Đăng nhập Google chưa hoàn tất"}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {errorMessage}
            </p>
            <Link
              href="/login"
              prefetch={false}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isEn ? "Back to Sign In" : "Quay lại trang đăng nhập"}
            </Link>
          </div>
        </main>
      ) : (
        <main className="min-h-[60vh]" aria-hidden="true" />
      )}
    </div>
  );
}
