"use client";

import React, { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  attachTabLifecycleListeners,
  ensureActiveTabSession,
  hasFreshAuthHandoffCookie,
  hasSupabaseAuthSessionCookie,
  isProtectedRoutePath,
  TAB_AUTH_STORAGE_KEY,
} from "@/lib/auth/session-lifecycle";
import {
  invalidateAllClientCaches,
  signOutUser,
} from "@/lib/db/audit-service";

/**
 * Global client guard mounted in RootLayout.
 * Enforces ephemeral tab/browser session policy:
 * - Guests and active tabs render with 0ms overhead.
 * - Closing the web tab (when no other SoiSàn tab remains open) or closing Chrome
 *   automatically wipes the stale session and forces a fresh login before any
 *   previous user data can appear.
 */
export function SessionLifecycleGuard() {
  const [overlayMsg, setOverlayMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    let cancelled = false;

    const detach = attachTabLifecycleListeners(() => {
      invalidateAllClientCaches();
      window.location.replace("/?signedOut=1");
    });

    const cookieStr = document.cookie ?? "";
    const hasAuthCookie = hasSupabaseAuthSessionCookie(cookieStr);
    const hasFreshCookie = hasFreshAuthHandoffCookie(cookieStr);
    let hasTabMarker = false;
    try {
      hasTabMarker = window.sessionStorage.getItem(TAB_AUTH_STORAGE_KEY) === "1";
    } catch {
      hasTabMarker = false;
    }

    // Only display the protective veil when we have a potentially stale cookie
    // without a confirmed tab marker (e.g., reopened tab after closing site/Chrome)
    if (hasAuthCookie && !hasFreshCookie && !hasTabMarker) {
      setOverlayMsg("Đang kiểm tra bảo mật phiên đăng nhập...");
    }

    void ensureActiveTabSession().then(async (status) => {
      if (cancelled) return;

      if (status !== "expired") {
        setOverlayMsg(null);
        return;
      }

      setOverlayMsg(
        "Phiên đăng nhập trước đã kết thúc — đang làm mới an toàn..."
      );
      try {
        await signOutUser({ broadcast: true });
      } catch {
        // Proceed with clean navigation even if network is offline
      }

      if (cancelled) return;

      const pathname = window.location.pathname || "/";
      if (isProtectedRoutePath(pathname) || pathname === "/login") {
        window.location.replace("/login?reason=session_expired");
      } else if (pathname === "/") {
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
