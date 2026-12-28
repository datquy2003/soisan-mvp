"use client";

import React, { useState } from "react";
import {
  KeyRound,
  Lock,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowLeft,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";

export function ResetPasswordClient({ targetEmail }: { targetEmail: string }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Mật khẩu mới cần tối thiểu 6 ký tự.");
      return;
    }
    if (password.length > 128) {
      setError("Mật khẩu mới tối đa 128 ký tự.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/complete-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmPassword }),
        cache: "no-store",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        code?: string;
        error?: string;
      };

      if (!res.ok || !payload.ok) {
        throw new Error(
          payload.error ??
            "Liên kết đặt lại mật khẩu đã hết hạn hoặc đã được sử dụng. Vui lòng yêu cầu gửi lại email."
        );
      }

      setDone(true);
      window.setTimeout(() => {
        window.location.replace("/login");
      }, 1500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật mật khẩu lúc này. Vui lòng thử lại."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCancelToLogin = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await fetch("/api/auth/cancel-password-reset", {
        method: "POST",
        cache: "no-store",
      });
    } finally {
      window.location.replace("/login");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
              <KeyRound className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Đặt lại mật khẩu mới
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {targetEmail ? (
                <>
                  Nhập mật khẩu mới cho tài khoản{" "}
                  <strong className="text-slate-800">{targetEmail}</strong>.
                </>
              ) : (
                "Nhập mật khẩu mới cho tài khoản SoiSàn của bạn."
              )}
            </p>
          </div>

          {done ? (
            <div className="space-y-3 py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <p className="text-sm font-bold text-slate-900">
                Đổi mật khẩu thành công!
              </p>
              <p className="text-xs text-slate-500">
                Đang chuyển bạn về trang đăng nhập để đăng nhập bằng mật khẩu mới...
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleReset(e)} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mật khẩu mới
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    minLength={6}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-10 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    aria-label="Hiện hoặc ẩn mật khẩu"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPasswords ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nhập lại mật khẩu mới
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPasswords ? "text" : "password"}
                    required
                    minLength={6}
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại giống mật khẩu trên"
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || cancelling}
                className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {loading ? "Đang cập nhật..." : "Cập nhật mật khẩu mới"}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  disabled={cancelling || loading}
                  onClick={() => void handleCancelToLogin()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 underline hover:text-slate-900 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {cancelling ? "Đang hủy..." : "Hủy & quay lại trang đăng nhập"}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
