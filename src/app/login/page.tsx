"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Mail,
  Lock,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Info,
  KeyRound,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { invalidateAllClientCaches } from "@/lib/db/audit-service";
import { AppHeader } from "@/components/AppHeader";

type AuthMode = "login" | "signup" | "forgot";

function GoogleLogoIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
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

export default function LoginPage() {
  const router = useRouter();
  const supabaseConfigured = isSupabaseConfigured();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errCode = params.get("error");
    if (errCode === "account_banned") {
      setError(
        "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ."
      );
      window.history.replaceState(null, "", "/login");
    } else if (errCode === "auth_callback_failed") {
      setError(
        "Đăng nhập / xác minh không thành công hoặc liên kết đã hết hạn. Vui lòng thử lại."
      );
      window.history.replaceState(null, "", "/login");
    }
  }, []);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setMessage(null);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setMessage(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Chưa cấu hình biến môi trường Supabase trong file .env.local.");
      return;
    }

    setGoogleLoading(true);
    try {
      invalidateAllClientCaches();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (oauthErr) {
        const lower = oauthErr.message.toLowerCase();
        if (lower.includes("provider is not enabled")) {
          throw new Error(
            "Đăng nhập Google chưa được bật trong Supabase Dashboard (Authentication → Providers → Google)."
          );
        }
        throw oauthErr;
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể kết nối đăng nhập Google."
      );
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Chưa cấu hình biến môi trường Supabase trong file .env.local.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "login") {
        invalidateAllClientCaches();
        const { data, error: signInErr } =
          await supabase.auth.signInWithPassword({
            email,
            password,
          });
        if (signInErr) {
          const lower = signInErr.message.toLowerCase();
          if (lower.includes("banned")) {
            throw new Error(
              "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ."
            );
          }
          if (lower.includes("email not confirmed")) {
            throw new Error(
              "Tài khoản chưa xác minh email! Vui lòng mở hộp thư Gmail (kiểm tra cả mục Spam) và bấm vào liên kết xác nhận trước khi đăng nhập."
            );
          }
          if (lower.includes("invalid login credentials")) {
            throw new Error(
              "Email hoặc mật khẩu không chính xác (hoặc tài khoản chưa được đăng ký)."
            );
          }
          throw signInErr;
        }

        // Check if account is banned in profiles table immediately
        if (data.user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("is_banned")
            .eq("id", data.user.id)
            .single();
          if (profile?.is_banned) {
            await supabase.auth.signOut();
            throw new Error(
              "Tài khoản đang bị cấm sử dụng, vui lòng liên hệ nhà cung cấp để được hỗ trợ."
            );
          }
        }

        router.push("/dashboard");
        router.refresh();
      } else if (mode === "signup") {
        const { error: signUpErr } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName.trim() || email.split("@")[0] },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (signUpErr) throw signUpErr;
        setMessage(
          "Đăng ký thành công! Vui lòng mở hộp thư Gmail (kiểm tra cả mục Spam) và bấm link xác minh để kích hoạt tài khoản."
        );
      } else {
        const res = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            origin: window.location.origin,
          }),
        });
        const payload = (await res.json()) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(
            payload.error ?? "Không thể gửi yêu cầu khôi phục mật khẩu."
          );
        }
        setMessage(
          "Đã gửi liên kết đặt lại mật khẩu tới email của bạn! Vui lòng kiểm tra hộp thư đến (và cả mục Spam/Quảng cáo) rồi bấm vào link để tạo mật khẩu mới."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Có lỗi xảy ra khi xác thực."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-base font-black text-white">
              {mode === "forgot" ? <KeyRound className="h-5 w-5" /> : "SS"}
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              {mode === "login"
                ? "Đăng nhập SoiSàn Cloud"
                : mode === "signup"
                  ? "Tạo tài khoản SoiSàn miễn phí"
                  : "Khôi phục mật khẩu"}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {mode === "forgot"
                ? "Nhập email bạn đã dùng đăng ký, hệ thống sẽ gửi link tạo mật khẩu mới."
                : "Lưu bảng giá vốn SKU, quản lý nhiều gian hàng và theo dõi lịch sử đối soát."}
            </p>
          </div>

          {!supabaseConfigured && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="mb-1 flex items-center gap-1.5 font-bold">
                <Info className="h-4 w-4 text-amber-600" />
                Chưa kết nối Supabase (.env.local)
              </div>
              <p className="leading-relaxed">
                Bạn vẫn có thể dùng thử toàn bộ tính năng Dashboard, lưu lịch sử &amp; tạo Shop ở{" "}
                <strong>Chế độ Cục bộ</strong> ngay bây giờ.
              </p>
              <Link
                href="/dashboard"
                className="mt-3 inline-flex items-center gap-1 font-bold text-slate-900 underline"
              >
                Vào Dashboard (Chế độ Cục bộ)
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          {/* Mode Toggle (Login / Signup) */}
          {mode !== "forgot" ? (
            <div className="mb-5 flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  mode === "login"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => switchMode("signup")}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  mode === "signup"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                Đăng ký mới
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="mb-4 inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại đăng nhập
            </button>
          )}

          {/* Quick Google / Gmail OAuth Button */}
          {mode !== "forgot" && (
            <div className="mb-5">
              <button
                type="button"
                disabled={googleLoading || loading || !supabaseConfigured}
                onClick={() => void handleGoogleSignIn()}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border-2 border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <GoogleLogoIcon />
                <span>
                  {googleLoading
                    ? "Đang chuyển sang Google..."
                    : mode === "login"
                      ? "Tiếp tục nhanh bằng Google (Gmail)"
                      : "Đăng ký nhanh 1 chạm bằng Google"}
                </span>
              </button>
              <p className="mt-1.5 text-center text-[11px] text-slate-400">
                Tự động đồng bộ nếu bạn đã từng đăng ký bằng đúng Gmail này
              </p>

              <div className="relative my-4 flex items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  hoặc dùng Email &amp; Mật khẩu
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tên chủ shop / Kế toán
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="VD: Nguyễn Minh Anh"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="shop@domain.vn"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            {mode !== "forgot" && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Mật khẩu
                  </label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline"
                    >
                      Quên mật khẩu?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {message && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || googleLoading || !supabaseConfigured}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading
                ? "Đang xử lý..."
                : mode === "login"
                  ? "Đăng nhập"
                  : mode === "signup"
                    ? "Tạo tài khoản"
                    : "Gửi link đặt lại mật khẩu"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
