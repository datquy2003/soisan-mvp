"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Crown,
  QrCode,
  Copy,
  CheckCircle2,
  X,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  checkSubscriptionStatus,
  createPendingSubscription,
  getCurrentProfile,
  getStorageMode,
  simulateLocalProUpgrade,
} from "@/lib/db/audit-service";
import type {
  PaidPlanCode,
  SubscriptionRecord,
  UserProfile,
} from "@/lib/db/types";
import {
  buildVietQrImageUrl,
  getVietQrConfig,
  PLANS,
} from "@/lib/payments/vietqr";
import { formatVnd } from "@/lib/reconcile/engine";

export default function PricingPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeCheckout, setActiveCheckout] =
    useState<SubscriptionRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [activated, setActivated] = useState(false);
  const mode = getStorageMode();
  const qrCfg = getVietQrConfig();

  useEffect(() => {
    void getCurrentProfile().then(setProfile);
  }, []);

  // Poll Supabase subscription status every 4s while QR modal is open
  useEffect(() => {
    if (!activeCheckout || activated || mode !== "supabase") return;
    const timer = window.setInterval(async () => {
      const st = await checkSubscriptionStatus(activeCheckout.paymentRef);
      if (st === "active") {
        setActivated(true);
        const updated = await getCurrentProfile();
        setProfile(updated);
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activeCheckout, activated, mode]);

  const handleSelectPaidPlan = async (planCode: PaidPlanCode) => {
    setError(null);
    setActivated(false);
    setCreating(true);
    try {
      const sub = await createPendingSubscription(planCode);
      setActiveCheckout(sub);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể khởi tạo mã VietQR."
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCopyRef = async (ref: string) => {
    try {
      await navigator.clipboard.writeText(ref);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSimulateLocalPayment = () => {
    if (!activeCheckout) return;
    const updated = simulateLocalProUpgrade(activeCheckout.planCode);
    setProfile(updated);
    setActivated(true);
  };

  const planList = [PLANS.free, PLANS.pro, PLANS.agency];

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
        <div className="mb-10 text-center">
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1 text-xs font-bold text-amber-800">
            <QrCode className="h-3.5 w-3.5" />
            Thanh toán tự động 24/7 qua VietQR (SePay / PayOS) — Kích hoạt sau 5 giây
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Bảng giá minh bạch cho Chủ Shop &amp; Kế toán TMĐT
          </h1>
          <p className="mx-auto mt-2.5 max-w-2xl text-sm text-slate-600">
            Chỉ cần soi ra 1–2 đơn hoàn sót phí là đã hoàn vốn tiền phần mềm cho cả năm. Không ràng buộc hợp đồng, hủy bất cứ lúc nào.
          </p>
        </div>

        {error && (
          <div className="mx-auto mb-6 max-w-2xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-xs font-semibold text-rose-700">
            {error}{" "}
            <Link href="/login" className="underline">
              Đăng nhập ngay
            </Link>
          </div>
        )}

        {/* 3 Pricing Cards */}
        <div className="grid gap-6 lg:grid-cols-3">
          {planList.map((plan) => {
            const currentTier = profile?.planTier ?? "free";
            const currentRank = PLANS[currentTier].rank;
            const isCurrent = Boolean(profile) && currentTier === plan.code;
            const isIncludedInHigherPlan =
              Boolean(profile) && currentRank > plan.rank;
            return (
              <div
                key={plan.code}
                className={`relative flex flex-col rounded-2xl border p-6 shadow-xs ${
                  plan.highlighted
                    ? "border-2 border-slate-900 bg-white shadow-md"
                    : "border-slate-200 bg-white"
                }`}
              >
                {plan.highlighted && (
                  <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-slate-900 px-3 py-0.5 text-[11px] font-bold text-white">
                    <Crown className="h-3 w-3 text-amber-400" />
                    Phổ biến nhất
                  </span>
                )}

                <div className="mb-4">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {plan.name}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">{plan.tagline}</p>
                </div>

                <div className="mb-6 flex items-baseline gap-1">
                  <span className="text-3xl font-black text-slate-900 tabular-nums">
                    {plan.priceVnd === 0 ? "0₫" : formatVnd(plan.priceVnd)}
                  </span>
                  {plan.priceVnd > 0 && (
                    <span className="text-xs font-medium text-slate-500">
                      / tháng
                    </span>
                  )}
                </div>

                <ul className="mb-8 flex-1 space-y-2.5 text-xs text-slate-700">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                {plan.code === "free" ? (
                  <Link
                    href="/"
                    className="block w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-center text-xs font-bold text-slate-800 hover:bg-slate-100"
                  >
                    {isCurrent
                      ? "Đang dùng gói Miễn phí"
                      : isIncludedInHigherPlan
                        ? "Đã bao gồm trong gói của bạn"
                        : "Dùng thử ngay"}
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={creating || isCurrent || isIncludedInHigherPlan}
                    onClick={() => void handleSelectPaidPlan(plan.code as PaidPlanCode)}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      plan.highlighted
                        ? "bg-slate-900 text-white hover:bg-slate-800"
                        : "bg-indigo-600 text-white hover:bg-indigo-700"
                    }`}
                  >
                    <QrCode className="h-4 w-4" />
                    {isCurrent
                      ? "Đang sử dụng gói này"
                      : isIncludedInHigherPlan
                        ? "Đã bao gồm trong gói Agency"
                        : creating
                          ? "Đang tạo mã QR..."
                          : `Nâng cấp ${plan.name} qua VietQR`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Security Note */}
        <div className="mt-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>
            Webhook xác thực giao dịch ngân hàng tự động qua SePay API Key — nâng cấp tức thì không cần gửi ảnh biên lai.
          </span>
        </div>
      </main>

      {/* VietQR Checkout Modal */}
      {activeCheckout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-slate-800" />
                <h3 className="text-sm font-bold text-slate-900">
                  Quét mã VietQR để nâng cấp {PLANS[activeCheckout.planCode].name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveCheckout(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 text-center">
              {activated ? (
                <div className="space-y-3 py-6">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
                  <h4 className="text-lg font-extrabold text-slate-900">
                    Kích hoạt gói {PLANS[activeCheckout.planCode].name} thành công!
                  </h4>
                  <p className="text-xs text-slate-600">
                    Tài khoản của bạn đã được mở khóa không giới hạn số đơn đối soát trong 30 ngày.
                  </p>
                  <Link
                    href="/"
                    className="mt-2 inline-block rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    Bắt đầu soi file không giới hạn
                  </Link>
                </div>
              ) : (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={buildVietQrImageUrl({
                      amountVnd: activeCheckout.amountVnd,
                      paymentRef: activeCheckout.paymentRef,
                    })}
                    alt="Mã VietQR thanh toán SoiSàn"
                    className="mx-auto h-60 w-60 rounded-xl border border-slate-200 bg-white object-contain p-2"
                  />

                  <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Ngân hàng:</span>
                      <span className="font-bold text-slate-900">
                        {qrCfg.bankCode} — {qrCfg.accountNo}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Chủ tài khoản:</span>
                      <span className="font-bold text-slate-900">
                        {qrCfg.accountName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Số tiền chính xác:</span>
                      <span className="font-extrabold text-rose-600 tabular-nums">
                        {formatVnd(activeCheckout.amountVnd)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                      <span className="text-slate-500">Nội dung CK:</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyRef(activeCheckout.paymentRef)}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 font-mono text-[11px] font-bold text-white hover:bg-slate-800"
                      >
                        {activeCheckout.paymentRef}
                        {copiedRef ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  {mode === "supabase" ? (
                    <div className="mt-4 flex items-center justify-center gap-2 text-xs font-medium text-indigo-700">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      Đang chờ tín hiệu chuyển khoản từ ngân hàng...
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2">
                      <p className="text-[11px] text-amber-700">
                        Đang ở Chế độ Cục bộ (chưa gắn khóa Supabase + SePay). Bạn có thể bấm nút bên dưới để test luồng nâng cấp ngay:
                      </p>
                      <button
                        type="button"
                        onClick={handleSimulateLocalPayment}
                        className="w-full rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Mô phỏng đã chuyển khoản thành công (Demo)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
