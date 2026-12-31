"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  attachTabLifecycleListeners,
  ensureActiveTabSession,
  hasFreshAuthHandoffCookie,
  hasSupabaseAuthSessionCookie,
  isProtectedRoutePath,
  markCurrentTabAuthenticated,
  TAB_AUTH_STORAGE_KEY,
} from "@/lib/auth/session-lifecycle";
import {
  isRefreshTokenRaceError,
  isTransientAuthError,
} from "@/lib/security/auth-gates";
import {
  getCurrentProfile,
  invalidateAllClientCaches,
  invalidateEntitlementDataCaches,
  peekCachedProfile,
  setCachedProfile,
  signOutUser,
} from "@/lib/db/audit-service";
import { resolveSafePostLoginRedirect } from "@/lib/payments/pricing-intent";

const LIVE_STATUS_CHECK_MIN_INTERVAL_MS = 2_500;

/**
 * Global client guard mounted in RootLayout.
 * Enforces:
 * 1) Ephemeral tab/browser session policy (closes stale sessions after browser/tab exit).
 * 2) Cross-tab sign-in & sign-out sync (tab sitting on /login redirects immediately when another tab logs in).
 * 3) Immediate kick-out on SPA navigation or tab focus when Admin deletes or bans an active user.
 */
export function SessionLifecycleGuard() {
  const pathname = usePathname();
  const [overlayMsg, setOverlayMsg] = useState<string | null>(null);
  const lastLiveCheckRef = useRef<number>(0);
  const kickInProgressRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    let cancelled = false;

    const detach = attachTabLifecycleListeners(
      () => {
        invalidateAllClientCaches();
        window.location.replace("/?signedOut=1");
      },
      (remoteRedirectTo) => {
        // Another tab just signed in: stamp this tab and leave /login cleanly
        if (hasSupabaseAuthSessionCookie(document.cookie ?? "")) {
          markCurrentTabAuthenticated();
        }
        invalidateAllClientCaches();
        const cur = window.location.pathname || "/";
        if (cur === "/login" || cur === "/auth/google-callback") {
          const target = resolveSafePostLoginRedirect(remoteRedirectTo);
          window.location.replace(target);
        }
      }
    );

    const cookieStr = document.cookie ?? "";
    const hasAuthCookie = hasSupabaseAuthSessionCookie(cookieStr);
    const hasFreshCookie = hasFreshAuthHandoffCookie(cookieStr);
    let hasTabMarker = false;
    try {
      hasTabMarker = window.sessionStorage.getItem(TAB_AUTH_STORAGE_KEY) === "1";
    } catch {
      hasTabMarker = false;
    }

    if (hasAuthCookie && !hasFreshCookie && !hasTabMarker) {
      setOverlayMsg("Đang kiểm tra bảo mật phiên đăng nhập...");
    }

    void ensureActiveTabSession().then(async (status) => {
      if (cancelled) return;

      if (status !== "expired") {
        setOverlayMsg(null);
        return;
      }

      setOverlayMsg("Phiên đăng nhập đã kết thúc...");
      try {
        await signOutUser({ broadcast: true });
      } catch {
        // Proceed with clean navigation even if network is offline
      }

      if (cancelled) return;

      const curPath = window.location.pathname || "/";
      if (isProtectedRoutePath(curPath) || curPath === "/login") {
        window.location.replace("/login?reason=session_expired");
      } else if (curPath === "/") {
        window.location.replace("/?sessionEnded=1");
      } else {
        window.location.reload();
      }
    });

    return () => {
      cancelled = true;
      detach();
    };
  }, []);

  // Immediate live revocation check on client-side SPA navigation & tab visibility focus:
  // if Admin bans or deletes an active user while they are already browsing, kick immediately!
  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const verifyLiveAccountStatus = async (force = false) => {
      if (kickInProgressRef.current) return;
      if (!hasSupabaseAuthSessionCookie(document.cookie ?? "")) return;
      const curPath = window.location.pathname || "/";
      if (
        curPath.startsWith("/auth/") ||
        curPath.startsWith("/reset-password")
      ) {
        return;
      }

      const now = Date.now();
      if (
        !force &&
        now - lastLiveCheckRef.current < LIVE_STATUS_CHECK_MIN_INTERVAL_MS
      ) {
        return;
      }
      lastLiveCheckRef.current = now;

      try {
        const res = await fetch("/api/auth/session-status", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          status?:
            | "active"
            | "banned"
            | "deleted"
            | "guest"
            | "refresh_race"
            | "unauthenticated";
          role?: "user" | "superadmin";
          planTier?: "free" | "pro" | "agency";
          planExpiresAt?: string | null;
        };
        if (!data.ok) return;

        if (data.status === "deleted") {
          kickInProgressRef.current = true;
          await signOutUser({ broadcast: true });
          window.location.replace("/login?reason=account_removed");
        } else if (
          data.status === "refresh_race" ||
          data.status === "unauthenticated"
        ) {
          // Confirm through the browser client's single-tab navigator.locks mutex so an
          // in-flight 1-hour JWT refresh-token rotation NEVER causes a false logout on PC!
          const browserSupabase = getSupabaseBrowserClient();
          if (!browserSupabase) return;
          const {
            data: { user: liveUser },
            error: liveErr,
          } = await browserSupabase.auth.getUser();
          if (
            liveUser ||
            isTransientAuthError(liveErr) ||
            isRefreshTokenRaceError(liveErr)
          ) {
            return;
          }
          if (kickInProgressRef.current) return;
          kickInProgressRef.current = true;
          const isDeleted =
            (liveErr?.code ?? "").toLowerCase() === "user_not_found" ||
            (liveErr?.message ?? "")
              .toLowerCase()
              .includes("user from sub claim in jwt does not exist");
          await signOutUser({ broadcast: true });
          if (isDeleted) {
            window.location.replace("/login?reason=account_removed");
          } else if (isProtectedRoutePath(curPath) || curPath === "/login") {
            window.location.replace("/login?reason=session_expired");
          } else if (curPath === "/") {
            window.location.replace("/?sessionEnded=1");
          } else {
            window.location.reload();
          }
        } else if (data.status === "banned" && !curPath.startsWith("/banned")) {
          kickInProgressRef.current = true;
          invalidateAllClientCaches();
          window.location.replace("/banned");
        } else if (data.status === "active") {
          if (curPath === "/login") {
            const rawNext = new URLSearchParams(window.location.search).get(
              "next"
            );
            window.location.replace(resolveSafePostLoginRedirect(rawNext));
            return;
          }
          // Live cross-window plan / QA expiry sync: if Admin or SePay just changed
          // this user's planTier, role, or planExpiresAt (e.g. 10s QA countdown!),
          // update cached profile & entitlements immediately on tab/window focus without F5!
          const cached = peekCachedProfile();
          if (
            cached &&
            ((data.planTier && data.planTier !== cached.planTier) ||
              (data.role && data.role !== cached.role) ||
              (data.planExpiresAt !== undefined &&
                (data.planExpiresAt ?? null) !==
                  (cached.planExpiresAt ?? null)))
          ) {
            invalidateEntitlementDataCaches();
            const fresh = await getCurrentProfile({ forceRefresh: true }).catch(
              () => null
            );
            if (fresh) {
              setCachedProfile(fresh);
              window.dispatchEvent(
                new CustomEvent("soisan-entitlements-synced")
              );
            }
          }
        }
      } catch {
        // Ignore transient offline hiccups
      }
    };

    void verifyLiveAccountStatus(false);

    let visibilityTimer: number | null = null;
    const scheduleFocusProbe = (delayMs: number) => {
      if (visibilityTimer !== null) {
        window.clearTimeout(visibilityTimer);
        visibilityTimer = null;
      }
      visibilityTimer = window.setTimeout(() => {
        visibilityTimer = null;
        void verifyLiveAccountStatus(true);
      }, delayMs);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        // Brief settle window so mobile Safari/5G wakes up its network socket & any in-flight
        // token refresh before probing `/api/auth/session-status`.
        scheduleFocusProbe(500);
      }
    };

    const onWindowFocus = () => {
      if (document.visibilityState === "visible") {
        scheduleFocusProbe(250);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);
    return () => {
      if (visibilityTimer !== null) {
        window.clearTimeout(visibilityTimer);
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
    };
  }, [pathname]);

  if (!overlayMsg) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-50/98 backdrop-blur-xs"
    >
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 text-center shadow-sm">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Loader2 className="h-4 w-4 animate-spin text-slate-700" />
          <span>{overlayMsg}</span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500">
          SoiSàn tự động đóng phiên khi bạn thoát trang hoặc tắt trình duyệt để bảo vệ dữ liệu gian hàng.
        </p>
      </div>
    </div>
  );
}
