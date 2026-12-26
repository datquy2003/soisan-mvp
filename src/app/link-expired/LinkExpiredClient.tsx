"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { ClockAlert, ArrowRight, LayoutDashboard, LogIn } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useLocale } from "@/components/LocaleProvider";

export function LinkExpiredClient({
  kind,
  isSignedIn,
}: {
  kind: "signup" | "recovery" | "generic";
  isSignedIn: boolean;
}) {
  const { locale } = useLocale();
  const isEn = locale === "en";

  useEffect(() => {
    // Consume the one-time expired-link gate cookie immediately so reloading/revisiting URL directly is blocked
    void fetch("/api/auth/clear-flash", {
      method: "POST",
      cache: "no-store",
    }).catch(() => undefined);
  }, []);

  const title = isEn
    ? kind === "recovery"
      ? "Password Reset Link Expired"
      : kind === "signup"
        ? "Email Verification Link Expired or Already Used"
        : "Verification Link Is No Longer Valid"
    : kind === "recovery"
      ? "Liên kết đặt lại mật khẩu đã hết hạn"
      : kind === "signup"
        ? "Liên kết xác thực email đã hết hạn hoặc đã được sử dụng"
        : "Liên kết xác thực không còn hiệu lực";

  const description = isEn
    ? kind === "recovery"
      ? "Each password reset link is single-use and expires quickly to protect your account. Please request a fresh password reset email."
      : "Each email verification link is single-use and valid for a limited time. If you already clicked it earlier, your account may already be active — try signing in or requesting a new link."
    : kind === "recovery"
      ? "Mỗi liên kết đặt lại mật khẩu chỉ có hiệu lực sử dụng duy nhất 1 lần trong thời gian ngắn để bảo vệ tài khoản của bạn. Vui lòng yêu cầu gửi lại email đặt lại mật khẩu mới."
      : "Mỗi liên kết xác thực email chỉ có hiệu lực 1 lần trong thời gian giới hạn. Nếu bạn đã bấm xác thực trước đó, tài khoản có thể đã được kích hoạt — bạn hãy thử đăng nhập hoặc yêu cầu gửi lại email xác minh mới.";

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto flex max-w-md items-center justify-center px-4 py-14">
        <div className="w-full rounded-2xl border border-amber-200 bg-white p-7 text-center shadow-xs">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
            <ClockAlert className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">{title}</h1>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
            {description}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            {isSignedIn ? (
              <Link
                href="/dashboard"
                prefetch={false}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <LayoutDashboard className="h-4 w-4" />
                {isEn ? "Back to History & Shops" : "Quay lại Lịch sử & Shop"}
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  prefetch={false}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <LogIn className="h-4 w-4" />
                  {kind === "recovery"
                    ? isEn
                      ? "Request a New Reset Link"
                      : "Yêu cầu link đặt lại mật khẩu mới"
                    : isEn
                      ? "Go to Sign In"
                      : "Đi tới trang Đăng nhập"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/"
                  prefetch={false}
                  className="inline-flex w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {isEn ? "Back to SoiSàn Home" : "Về trang chủ SoiSàn"}
                </Link>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
