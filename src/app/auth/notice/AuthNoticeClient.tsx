"use client";

import React, { useState } from "react";
import { CheckCircle2, LogOut, LayoutDashboard, Loader2 } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useLocale } from "@/components/LocaleProvider";
import { signOutUser } from "@/lib/db/audit-service";

export function AuthNoticeClient({
  targetEmail,
  currentEmail,
}: {
  targetEmail: string;
  currentEmail: string;
}) {
  const { locale } = useLocale();
  const isEn = locale === "en";
  const [busyAction, setBusyAction] = useState<"switch" | "stay" | null>(null);

  const handleSwitchAccount = async () => {
    if (busyAction) return;
    setBusyAction("switch");
    try {
      await fetch("/api/auth/cancel-recovery-switch", {
        method: "POST",
        cache: "no-store",
      }).catch(() => undefined);
      await signOutUser({ broadcast: true });
    } finally {
      const target = targetEmail
        ? `/login?email=${encodeURIComponent(targetEmail)}`
        : "/login";
      window.location.replace(target);
    }
  };

  const handleStayCurrent = async () => {
    if (busyAction) return;
    setBusyAction("stay");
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
        <div className="w-full rounded-2xl border border-emerald-200 bg-white p-7 text-center shadow-xs">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>

          <h1 className="text-lg font-extrabold text-slate-900">
            {isEn ? "Email Verified Successfully!" : "Xác thực email thành công!"}
          </h1>

          <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
            {isEn ? (
              <>
                Account{" "}
                <strong className="text-slate-900">{targetEmail || "new"}</strong>{" "}
                has completed email verification and is ready to sign in.
              </>
            ) : (
              <>
                Tài khoản{" "}
                <strong className="text-slate-900">{targetEmail || "mới"}</strong> đã
                được xác thực email hoàn tất và sẵn sàng đăng nhập.
              </>
            )}
          </p>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-[11px] leading-relaxed text-slate-600">
            {isEn ? (
              <>
                Your browser is still keeping{" "}
                <strong className="text-slate-900">{currentEmail}</strong> signed
                in so work in other tabs is not interrupted. How would you like
                to continue?
              </>
            ) : (
              <>
                Trình duyệt hiện vẫn đang giữ an toàn phiên đăng nhập của{" "}
                <strong className="text-slate-900">{currentEmail}</strong> để không
                làm gián đoạn công việc ở các tab khác. Bạn muốn tiếp tục thế nào?
              </>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleSwitchAccount()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busyAction === "switch" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              <span>
                {isEn
                  ? `Sign out ${currentEmail} & sign in as ${targetEmail || "new account"}`
                  : `Đăng xuất ${currentEmail} để đăng nhập ${targetEmail || "tài khoản mới"}`}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleStayCurrent()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busyAction === "stay" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LayoutDashboard className="h-4 w-4" />
              )}
              <span>
                {isEn
                  ? `Continue using ${currentEmail}`
                  : `Tiếp tục dùng tài khoản ${currentEmail}`}
              </span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
