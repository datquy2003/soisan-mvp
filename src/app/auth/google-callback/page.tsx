"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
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

export default function GoogleOidcCallbackPage() {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const completeGoogleSignIn = async () => {
      const rawHash = window.location.hash || "";
      const rawSearch = window.location.search || "";

      // Direct URL visit with no OAuth callback fragment/query -> redirect cleanly
      if (!rawHash && !rawSearch) {
        const isSignedIn = hasSupabaseAuthSessionCookie(document.cookie ?? "");
        router.replace(isSignedIn ? "/dashboard" : "/login");
        return;
      }

      // Immediately scrub #id_token / error parameters from browser history
      window.history.replaceState(null, "", GOOGLE_CALLBACK_PATH);

      const parsed = rawHash
        ? parseGoogleOidcHashFragment(rawHash)
        : parseGoogleOidcHashFragment(rawSearch.replace(/^\?/, "#"));
      const stored = readAndConsumeStoredOidcState();

      const validation = validateGoogleOidcCallback({ parsed, stored });
      if (!validation.ok) {
        if (validation.code === "google_cancelled") {
          router.replace("/login?error=google_cancelled");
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
          setErrorMessage("Chưa cấu hình kết nối Supabase cho ứng dụng.");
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
          throw new Error(mapGoogleIdTokenError(idTokenErr.message));
        }

        if (data.user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("is_banned")
            .eq("id", data.user.id)
            .single();
          if (profile?.is_banned) {
            await supabase.auth.signOut();
            router.replace("/login?error=account_banned");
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
              : "Không thể xác thực tài khoản Google lúc này."
          );
        }
      }
    };

    void completeGoogleSignIn();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto flex max-w-md items-center justify-center px-4 py-16">
        <div className="w-full rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-xs">
          {errorMessage ? (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h1 className="text-lg font-extrabold text-slate-900">
                Đăng nhập Google chưa hoàn tất
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {errorMessage}
              </p>
              <Link
                href="/login"
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Quay lại trang đăng nhập
              </Link>
            </>
          ) : (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Loader2 className="h-4 w-4 animate-spin text-slate-600" />
                <span>Đang hoàn tất đăng nhập Google...</span>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Vui lòng chờ giây lát để SoiSàn đồng bộ tài khoản của bạn.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
