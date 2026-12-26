"use client";

import React, { useState } from "react";
import {
  ShieldAlert,
  LogOut,
  LayoutDashboard,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useLocale } from "@/components/LocaleProvider";
import {
  broadcastForceSignOut,
  clearTabSessionMarkers,
} from "@/lib/auth/session-lifecycle";
import { invalidateAllClientCaches } from "@/lib/db/audit-service";

export function SwitchConfirmClient({
  currentEmail,
}: {
  currentEmail: string;
}) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const [busyAction, setBusyAction] = useState<"confirm" | "cancel" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const handleConfirmSwitch = async () => {
    if (busyAction) return;
    setBusyAction("confirm");
    setError(null);
    try {
      const res = await fetch("/api/auth/confirm-recovery-switch", {
        method: "POST",
        cache: "no-store",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        redirectTo?: string;
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        throw new Error(
          payload.error ??
            (isEn
              ? "Could not confirm password-reset session switch."
              : "Không thể xác nhận chuyển phiên đặt lại mật khẩu.")
        );
      }

      // Wipe client caches & broadcast signout to other open tabs of Account A
      invalidateAllClientCaches();
      clearTabSessionMarkers();
      try {
        window.sessionStorage.clear();
      } catch {
        // Ignore storage errors
      }
      broadcastForceSignOut();

      window.location.replace(payload.redirectTo || "/reset-password");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "An error occurred. Please try again."
            : "Đã xảy ra lỗi. Vui lòng thử lại."
      );
      setBusyAction(null);
    }
  };

  const handleCancelKeepCurrent = async () => {
    if (busyAction) return;
    setBusyAction("cancel");
    try {
      await fetch("/api/auth/cancel-recovery-switch", {
        method: "POST",
        cache: "no-store",
      }).catch(() => undefined);
    } finally {
      window.location.replace("/dashboard");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto flex max-w-md items-center justify-center px-4 py-14">
        <div className="w-full rounded-2xl border border-amber-200 bg-white p-7 text-center shadow-xs">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
            <ShieldAlert className="h-6 w-6" />
          </div>

          <h1 className="text-lg font-extrabold text-slate-900">
            {isEn
              ? "Signed in to Another Account"
              : "Bạn đang đăng nhập tài khoản khác"}
          </h1>

          <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
            {isEn ? (
              <>
                This browser is currently signed in as{" "}
                <strong className="text-slate-900">{currentEmail}</strong>. To
                safely reset a password via your email link without mixing
                accounts, we need to sign out of the current session first.
              </>
            ) : (
              <>
                Trình duyệt hiện đang đăng nhập{" "}
                <strong className="text-slate-900">{currentEmail}</strong>. Để đặt
                lại mật khẩu từ liên kết trong email an toàn (không bị lẫn tài
                khoản), hệ thống cần đăng xuất phiên hiện tại trước.
              </>
            )}
          </p>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-[11px] leading-relaxed text-slate-600">
            {isEn ? (
              <>
                The email link has <strong>not been consumed yet</strong>. If
                you click <em>Cancel</em>, your current session for{" "}
                <strong className="text-slate-900">{currentEmail}</strong> stays
                completely intact.
              </>
            ) : (
              <>
                Liên kết trong email vẫn <strong>chưa bị sử dụng</strong>. Nếu bạn
                bấm <em>Hủy</em>, phiên làm việc hiện tại của{" "}
                <strong className="text-slate-900">{currentEmail}</strong> sẽ được
                giữ nguyên hoàn toàn.
              </>
            )}
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-left text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleConfirmSwitch()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busyAction === "confirm" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              <span>
                {isEn
                  ? `Sign out ${currentEmail} & Reset Password`
                  : `Đăng xuất ${currentEmail} & đặt lại mật khẩu`}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCancelKeepCurrent()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busyAction === "cancel" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LayoutDashboard className="h-4 w-4" />
              )}
              <span>
                {isEn
                  ? `Cancel, keep ${currentEmail} signed in`
                  : `Hủy, giữ nguyên phiên ${currentEmail}`}
              </span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
