"use client";

import React from "react";
import { Ban, LogOut, Mail } from "lucide-react";
import { signOutUser } from "@/lib/db/audit-service";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/site-config";
import { useLocale } from "@/components/LocaleProvider";

export function BannedPageClient() {
  const { locale } = useLocale();
  const isEn = locale === "en";

  const handleLogout = async () => {
    await signOutUser();
    window.location.replace("/login");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
          <Ban className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-extrabold text-slate-900">
          {isEn ? "Account Suspended" : "Tài khoản đang bị cấm sử dụng"}
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          {isEn ? (
            <>
              Your account is currently suspended. Please contact our support team at{" "}
              <a
                href={SUPPORT_MAILTO}
                className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline"
              >
                <Mail className="h-3.5 w-3.5" />
                {SUPPORT_EMAIL}
              </a>{" "}
              for review and reactivation assistance.
            </>
          ) : (
            <>
              Tài khoản của bạn hiện đang bị cấm sử dụng. Vui lòng liên hệ bộ phận
              hỗ trợ qua email{" "}
              <a
                href={SUPPORT_MAILTO}
                className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline"
              >
                <Mail className="h-3.5 w-3.5" />
                {SUPPORT_EMAIL}
              </a>{" "}
              để được kiểm tra và hỗ trợ mở khóa.
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
        >
          <LogOut className="h-4 w-4" />
          {isEn ? "Sign Out" : "Đăng xuất"}
        </button>
      </div>
    </div>
  );
}
