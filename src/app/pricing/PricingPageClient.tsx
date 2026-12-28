"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  Crown,
  QrCode,
  Copy,
  CheckCircle2,
  X,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Clock,
  Gift,
  LogIn,
  UserPlus,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useDataLoadingIndicator } from "@/lib/ui/use-data-loading-indicator";
import {
  checkSubscriptionStatus,
  createPendingSubscription,
  fetchBillingPricingContext,
  getCurrentProfile,
  getStorageMode,
  peekCachedBillingContext,
  peekCachedProfile,
  setCachedProfile,
  simulateLocalProUpgrade,
} from "@/lib/db/audit-service";
import type {
  BillingCycleMonths,
  PaidPlanCode,
  SubscriptionRecord,
  UserProfile,
} from "@/lib/db/types";
import {
  type ActiveProProrationContext,
  BILLING_CYCLES,
  buildVietQrImageUrl,
  calculateCyclePrice,
  computeSubscriptionWindow,
  EARLY_RENEWAL_BONUS_DAYS,
  evaluatePlanExpiry,
  findRecommendedAgencyUpgradeCycle,
  FIRST_TIME_ONE_MONTH_DISCOUNT_PCT,
  formatExactDateTimeVn,
  formatRemainingDurationVn,
  getVietQrConfig,
  inferPlanCycleInfo,
  MULTI_MONTH_DISCOUNT_PCT,
  PLANS,
  resolveInitialPricingHydration,
} from "@/lib/payments/vietqr";
import {
  buildLoginHrefForPricingIntent,
  parsePricingIntentFromSearch,
} from "@/lib/payments/pricing-intent";
import { formatVnd } from "@/lib/reconcile/engine";

export function PricingPageClient({
  initialIsGuest = false,
}: {
  initialIsGuest?: boolean;
}) {
  const cachedProf = peekCachedProfile();
  const cachedCtx = peekCachedBillingContext();
  const initialHydration = resolveInitialPricingHydration({
    cachedProfile: cachedProf,
    cachedBillingCtx: cachedCtx,
    isConfirmedGuest: initialIsGuest,
  });

  const [profile, setProfile] = useState<UserProfile | null>(() => cachedProf);
  const [selectedMonths, setSelectedMonths] = useState<BillingCycleMonths>(1);
  const [billingReady, setBillingReady] = useState<boolean>(
    () => initialHydration.billingReady
  );
  useDataLoadingIndicator(!billingReady);
  const [eligibleFirstMonthPromo, setEligibleFirstMonthPromo] =
    useState<boolean>(() => initialHydration.eligibleForFirstMonthPromo);
  const [prorationCtx, setProrationCtx] =
    useState<ActiveProProrationContext | null>(
      () => initialHydration.prorationCtx
    );

  const [activeCheckout, setActiveCheckout] =
    useState<SubscriptionRecord | null>(null);
  const [checkoutWindowPreview, setCheckoutWindowPreview] = useState<{
    startsAtIso: string;
    endsAtIso: string;
    stackedRenewal: boolean;
    bonusDaysAdded: number;
  } | null>(null);
  const [creatingPlan, setCreatingPlan] = useState<PaidPlanCode | null>(null);
  const [guestAuthPrompt, setGuestAuthPrompt] = useState<{
    planCode: PaidPlanCode;
    months: BillingCycleMonths;
    finalTotalVnd: number;
    originalTotalVnd: number;
    discountPct: number;
    isFirstMonthPromo: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [activated, setActivated] = useState(false);
  const [checkoutStaleReason, setCheckoutStaleReason] = useState<string | null>(
    null
  );
  const suppressSelfProfileEventRef = useRef(false);
  const mode = getStorageMode();
  const qrCfg = getVietQrConfig();

  const refreshState = useCallback(
    async (force = false, broadcastProfile = false) => {
      try {
        const [p, billingCtx] = await Promise.all([
          getCurrentProfile({ forceRefresh: force }),
          fetchBillingPricingContext({ forceRefresh: force }),
        ]);
        const next = resolveInitialPricingHydration({
          cachedProfile: p,
          cachedBillingCtx: billingCtx,
        });
        setProfile(p);
        setEligibleFirstMonthPromo(next.eligibleForFirstMonthPromo);
        setProrationCtx(next.prorationCtx);
        if (broadcastProfile) {
          suppressSelfProfileEventRef.current = true;
          try {
            setCachedProfile(p);
          } finally {
            suppressSelfProfileEventRef.current = false;
          }
        }
      } finally {
        setBillingReady(true);
      }
    },
    []
  );

  useEffect(() => {
    // Always revalidate fresh plan state in background (0ms instant if cached, skeleton if cold F5)
    void refreshState(true);
  }, [refreshState]);

  // Re-sync live if current paid plan expires while user is viewing /pricing
  useEffect(() => {
    const onUpdated = (event: Event) => {
      if (suppressSelfProfileEventRef.current) return;
      const next = (event as CustomEvent<UserProfile | null>).detail;
      if (next !== undefined) {
        setProfile(next);
        if (!next || next.planTier === "free") {
          setProrationCtx(null);
        }
      }
      void refreshState(true);
    };
    window.addEventListener("soisan-profile-updated", onUpdated);
    return () =>
      window.removeEventListener("soisan-profile-updated", onUpdated);
  }, [refreshState]);

  // Restore selected billing cycle if user returned to `/pricing?plan=...&months=...` after logging in
  useEffect(() => {
    const intent = parsePricingIntentFromSearch(window.location.search);
    if (intent.months) {
      setSelectedMonths(intent.months);
    }
    if (intent.plan || intent.months) {
      window.history.replaceState(null, "", "/pricing");
    }
  }, []);

  // Allow dismissing VietQR or Guest Login modal via Escape key
  useEffect(() => {
    if (!activeCheckout && !guestAuthPrompt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveCheckout(null);
        setCheckoutStaleReason(null);
        setGuestAuthPrompt(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeCheckout, guestAuthPrompt]);

  // Poll Supabase subscription status every 3.5s while QR modal is open
  useEffect(() => {
    if (!activeCheckout || activated || checkoutStaleReason || mode !== "supabase")
      return;
    const timer = window.setInterval(async () => {
      const st = await checkSubscriptionStatus(activeCheckout.paymentRef);
      if (st === "active") {
        // Refresh profile FIRST so the success modal shows the exact new expiry & total stacked months on frame 0
        await refreshState(true, true);
        setActivated(true);
      } else if (st === "cancelled" || st === "expired") {
        setCheckoutStaleReason(
          "Mã VietQR này đã hết hiệu lực (do bạn vừa tạo mã thanh toán mới ở tab khác hoặc gói cước vừa thay đổi). Vui lòng KHÔNG chuyển khoản theo mã cũ — hãy đóng cửa sổ và bấm tạo mã QR mới."
        );
        await refreshState(true, true);
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [activeCheckout, activated, checkoutStaleReason, mode, refreshState]);

  const handleSelectPaidPlan = async (planCode: PaidPlanCode) => {
    setError(null);
    setActivated(false);
    setCheckoutStaleReason(null);

    // Guests: show a friendly Login / Sign-up prompt immediately (0 redundant 401 API calls!)
    if (mode === "supabase" && !profile) {
      const guestQuote = calculateCyclePrice(
        planCode,
        selectedMonths,
        eligibleFirstMonthPromo,
        null
      );
      setGuestAuthPrompt({
        planCode,
        months: selectedMonths,
        finalTotalVnd: guestQuote.finalTotalVnd,
        originalTotalVnd: guestQuote.originalTotalVnd,
        discountPct: guestQuote.discountPct,
        isFirstMonthPromo: guestQuote.isFirstMonthPromo,
      });
      return;
    }

    setCreatingPlan(planCode);
    try {
      const sub = await createPendingSubscription(planCode, selectedMonths);
      const projected = computeSubscriptionWindow({
        now: new Date(),
        currentTier: profile?.planTier,
        currentStartedAt: profile?.planStartedAt,
        currentExpiresAt: profile?.planExpiresAt,
        incomingTier: sub.planCode,
        billingMonths: sub.billingMonths,
      });
      setCheckoutWindowPreview({
        startsAtIso: projected.startsAt.toISOString(),
        endsAtIso: projected.endsAt.toISOString(),
        stackedRenewal: projected.stackedRenewal,
        bonusDaysAdded: projected.bonusDaysAdded,
      });
      setActiveCheckout(sub);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể khởi tạo mã VietQR."
      );
    } finally {
      setCreatingPlan(null);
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

  const handleSimulateLocalPayment = async () => {
    if (!activeCheckout) return;
    simulateLocalProUpgrade(
      activeCheckout.planCode,
      activeCheckout.billingMonths
    );
    await refreshState(true, true);
    setActivated(true);
  };

  const expiryEval = profile
    ? evaluatePlanExpiry({
        planTier: profile.planTier,
        role: profile.role,
        planExpiresAt: profile.planExpiresAt,
      })
    : null;

  const currentTier = profile?.planTier ?? "free";
  const currentRank = PLANS[currentTier].rank;

  return (
    <div
      data-soisan-route="/pricing"
      className="min-h-screen bg-slate-50 pb-16"
    >
      <AppHeader />
      <main className="mx-auto min-h-[760px] max-w-6xl px-4 pt-9 sm:px-6">
        {/* Hero */}
        <div className="mb-7 text-center">
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1 text-xs font-bold text-amber-800">
            <QrCode className="h-3.5 w-3.5" />
            Thanh toán tự động 24/7 qua VietQR — Kích hoạt đúng từng giây
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Chọn gói &amp; Chu kỳ linh hoạt (1 / 3 / 6 / 12 tháng)
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-xs sm:text-sm text-slate-600">
            Trải nghiệm tháng đầu giảm ngay{" "}
            <strong>{FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}%</strong> (duy nhất lần đầu mỗi tài khoản), hoặc tiết kiệm cố định <strong>15% – 25%</strong> không giới hạn số lần khi đăng ký gói 3 / 6 / 12 tháng.
          </p>
        </div>

        {!billingReady ? (
          /* Clean Skeleton Shimmer on cold F5 load — prevents any flash of fake first-month Sale for Pro/Agency users! */
          <div className="space-y-6 animate-pulse">
            <div className="mx-auto h-16 max-w-2xl rounded-2xl bg-slate-200/70" />
            <div className="grid gap-6 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="flex h-[460px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6"
                >
                  <div className="space-y-3">
                    <div className="h-6 w-36 rounded-lg bg-slate-200" />
                    <div className="h-4 w-56 rounded bg-slate-100" />
                    <div className="mt-4 h-24 rounded-xl bg-slate-100" />
                    <div className="mt-6 space-y-2.5">
                      <div className="h-3.5 w-full rounded bg-slate-100" />
                      <div className="h-3.5 w-5/6 rounded bg-slate-100" />
                      <div className="h-3.5 w-4/5 rounded bg-slate-100" />
                      <div className="h-3.5 w-3/4 rounded bg-slate-100" />
                    </div>
                  </div>
                  <div className="h-10 w-full rounded-xl bg-slate-200" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* +3 Days Early Renewal Bonus Banner (Active ONLY inside <= 24h warning window!) */}
            {expiryEval?.shouldShow24hWarning && (
              <div className="mx-auto mb-5 max-w-4xl rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 shadow-xs">
                <div className="flex items-center gap-2.5">
                  <Gift className="h-5 w-5 shrink-0 text-rose-600" />
                  <div>
                    <div className="font-extrabold text-slate-900">
                      Ưu đãi đặc biệt trong khung 24h trước hạn: TẶNG THÊM +{EARLY_RENEWAL_BONUS_DAYS} NGÀY MIỄN PHÍ!
                    </div>
                    <p className="mt-0.5 text-amber-900">
                      Khi thanh toán gia hạn hoặc nâng cấp ngay hôm nay, bạn vừa giữ nguyên thời gian còn lại vừa được cộng thưởng tự động thêm{" "}
                      <strong>{EARLY_RENEWAL_BONUS_DAYS} ngày sử dụng miễn phí</strong> vào ngày hết hạn!
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Active Subscription Exact Timestamp Banner */}
            {profile && currentTier !== "free" && (
              <div className="mx-auto mb-7 max-w-4xl rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950 shadow-xs">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-extrabold text-emerald-900">
                        <span>
                          Gói hiện tại của bạn: {PLANS[currentTier].name}
                          {profile.planExpiresAt && (
                            <>
                              {" "}
                              <span className="ml-0.5 whitespace-nowrap font-bold text-emerald-800">
                                (
                                {
                                  inferPlanCycleInfo(
                                    profile.planStartedAt,
                                    profile.planExpiresAt
                                  ).label
                                }
                                )
                              </span>
                            </>
                          )}
                        </span>
                        {expiryEval?.msRemaining !== null &&
                          expiryEval?.msRemaining !== undefined && (
                            <span className="inline-flex shrink-0 whitespace-nowrap rounded-full bg-emerald-200/80 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">
                              Còn {formatRemainingDurationVn(expiryEval.msRemaining)}
                            </span>
                          )}
                      </div>
                      <div className="mt-1 text-emerald-800">
                        Đăng ký lúc:{" "}
                        <strong className="font-mono">
                          {formatExactDateTimeVn(profile.planStartedAt)}
                        </strong>{" "}
                        • Hết hạn lúc:{" "}
                        <strong className="font-mono">
                          {formatExactDateTimeVn(profile.planExpiresAt)}
                        </strong>
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-700">
                    {currentTier === "pro" && prorationCtx
                      ? "Nâng cấp lên Agency được tự động khấu trừ tiền thừa gói Pro!"
                      : "Gia hạn thêm sẽ tự cộng dồn nối tiếp vào giờ hết hạn!"}
                  </span>
                </div>
              </div>
            )}

            {/* Billing Cycle Selector (1 / 3 / 6 / 12 months) */}
            <div className="mx-auto mb-8 max-w-2xl">
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs sm:grid-cols-4">
                {BILLING_CYCLES.map((m) => {
                  const active = selectedMonths === m;
                  const badgeText =
                    m === 1
                      ? eligibleFirstMonthPromo
                        ? `Sale -${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% lần đầu`
                        : "Giá gốc"
                      : `Giảm ${MULTI_MONTH_DISCOUNT_PCT[m]}%`;

                  const badgeStyle =
                    m === 1 && eligibleFirstMonthPromo
                      ? active
                        ? "bg-rose-500 text-white"
                        : "bg-rose-100 text-rose-700"
                      : m > 1
                        ? active
                          ? "bg-emerald-500 text-white"
                          : "bg-emerald-100 text-emerald-800"
                        : active
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600";

                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedMonths(m)}
                      className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 text-xs font-bold transition-none ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                          : "border-slate-200/70 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`text-sm font-extrabold ${
                          active ? "text-white" : "text-slate-900"
                        }`}
                      >
                        {m} Tháng
                      </span>
                      <span
                        className={`mt-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${badgeStyle}`}
                      >
                        {badgeText}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedMonths === 1 && !eligibleFirstMonthPromo && (
                <p className="mt-2 text-center text-[11px] font-medium text-slate-500">
                  Tài khoản của bạn đã sử dụng ưu đãi giảm {FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% cho lần đầu tiên — gói 1 tháng áp dụng giá gốc. Chọn <strong>3 / 6 / 12 tháng</strong> để luôn được giảm cố định <strong>15% – 25%</strong>!
                </p>
              )}
            </div>

            {error && (
              <div className="mx-auto mb-6 max-w-2xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-xs font-semibold text-rose-700">
                {error}{" "}
                {!profile && (
                  <Link href="/login" className="underline">
                    Đăng nhập ngay
                  </Link>
                )}
              </div>
            )}

            {/* 3 Pricing Cards */}
            <div className="grid gap-6 lg:grid-cols-3">
              {/* Card 1: Free */}
              <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <div className="mb-4">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {PLANS.free.name}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">{PLANS.free.tagline}</p>
                </div>

                <div className="mb-6 flex items-baseline gap-1">
                  <span className="text-3xl font-black text-slate-900 tabular-nums">
                    0₫
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    / trọn đời
                  </span>
                </div>

                <ul className="mb-8 flex-1 space-y-2.5 text-xs leading-relaxed text-slate-700">
                  {PLANS.free.features.map((feat) => {
                    const isHeroFeature = feat.includes("giam tiền quá 15 ngày");
                    const isNewFeature = feat.includes("Đua hạn khiếu nại");
                    return (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        <span
                          className={
                            isHeroFeature || isNewFeature
                              ? "font-bold text-slate-900"
                              : ""
                          }
                        >
                          {feat}
                          {isHeroFeature && (
                            <span className="ml-1.5 inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-extrabold text-rose-700">
                              HOT
                            </span>
                          )}
                          {isNewFeature && (
                            <span className="ml-1.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                              MỚI
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <Link
                  href="/"
                  className="block w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-center text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  {profile && currentTier === "free"
                    ? "Đang dùng gói Miễn phí"
                    : currentRank > 0
                      ? "Đã bao gồm trong gói của bạn"
                      : "Dùng thử ngay"}
                </Link>
              </div>

              {/* Card 2 & 3: Pro and Agency */}
              {(["pro", "agency"] as const).map((code) => {
                const plan = PLANS[code];
                const quote = calculateCyclePrice(
                  code,
                  selectedMonths,
                  eligibleFirstMonthPromo,
                  prorationCtx
                );
                const isCurrent = Boolean(profile) && currentTier === code;
                const isIncludedInHigherPlan =
                  Boolean(profile) && currentRank > plan.rank;
                const isBusy = creatingPlan === code;

                return (
                  <div
                    key={code}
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

                    {quote.discountPct > 0 && (
                      <span
                        className={`absolute -top-3 right-6 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold text-white ${
                          quote.isFirstMonthPromo ? "bg-rose-600" : "bg-emerald-600"
                        }`}
                      >
                        <Sparkles className="h-3 w-3" />
                        {quote.isFirstMonthPromo
                          ? `SALE -${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% LẦN ĐẦU`
                          : `GIẢM ${quote.discountPct}%`}
                      </span>
                    )}

                    <div className="mb-4">
                      <h2 className="text-lg font-extrabold text-slate-900">
                        {plan.name}
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">{plan.tagline}</p>
                    </div>

                    {/* Price Display */}
                    <div className="mb-5 rounded-xl bg-slate-50 p-3.5">
                      {(quote.discountPct > 0 || quote.proratedCreditVnd > 0) && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-slate-400 line-through tabular-nums">
                            {formatVnd(quote.originalTotalVnd)}
                          </span>
                          {quote.discountAmountVnd > 0 && (
                            <span className="font-bold text-rose-600">
                              Giảm chu kỳ -{formatVnd(quote.discountAmountVnd)}
                            </span>
                          )}
                        </div>
                      )}

                      {quote.proratedCreditVnd > 0 && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                          Bù trừ gói Pro còn lại: -{formatVnd(quote.proratedCreditVnd)}
                        </div>
                      )}

                      {code === "agency" && quote.unappliedProCreditVnd > 0 && (
                        <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-950">
                          <p className="font-bold text-amber-900">
                            Lưu ý bảo vệ tiền thừa gói Pro:
                          </p>
                          <p className="mt-0.5">
                            Bạn còn{" "}
                            <strong>{formatVnd(quote.rawProUnusedCreditVnd)}</strong>{" "}
                            giá trị gói Pro. Nếu nâng lên chu kỳ {selectedMonths} tháng,
                            bạn sẽ bỏ phí{" "}
                            <strong className="text-rose-700">
                              {formatVnd(quote.unappliedProCreditVnd)}
                            </strong>{" "}
                            và rút ngắn hạn dùng.
                          </p>
                          {(() => {
                            const rec = findRecommendedAgencyUpgradeCycle(
                              prorationCtx,
                              eligibleFirstMonthPromo
                            );
                            if (!rec || rec === selectedMonths) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => setSelectedMonths(rec)}
                                className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                              >
                                Chuyển sang {rec} tháng (bù trừ trọn 100%)
                              </button>
                            );
                          })()}
                        </div>
                      )}

                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="text-3xl font-black text-slate-900 tabular-nums">
                          {formatVnd(quote.finalTotalVnd)}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          / {selectedMonths} tháng
                        </span>
                      </div>
                      {(quote.effectiveMonthlyVnd < plan.priceVnd ||
                        selectedMonths > 1) && (
                        <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                          {quote.effectiveMonthlyVnd < plan.priceVnd ? (
                            <>
                              Tương đương{" "}
                              <strong className="text-slate-800">
                                {formatVnd(quote.effectiveMonthlyVnd)}/tháng
                              </strong>{" "}
                              (Giá gốc {formatVnd(plan.priceVnd)}/tháng)
                            </>
                          ) : (
                            <>
                              Giá tiêu chuẩn:{" "}
                              <strong className="text-slate-800">
                                {formatVnd(plan.priceVnd)}/tháng
                              </strong>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    <ul className="mb-8 flex-1 space-y-2.5 text-xs leading-relaxed text-slate-700">
                      {plan.features.map((feat) => {
                        const isHeroFeature = feat.includes(
                          "giam tiền quá 15 ngày"
                        );
                        const isNewFeature = feat.includes("Đua hạn khiếu nại");
                        const isExclusiveFeature =
                          feat.startsWith("Độc quyền:");
                        return (
                          <li key={feat} className="flex items-start gap-2">
                            <Check
                              className={`mt-0.5 h-4 w-4 shrink-0 ${
                                isExclusiveFeature
                                  ? "text-indigo-600"
                                  : "text-emerald-600"
                              }`}
                            />
                            <span
                              className={
                                isHeroFeature ||
                                isNewFeature ||
                                isExclusiveFeature
                                  ? "font-bold text-slate-900"
                                  : ""
                              }
                            >
                              {feat}
                              {isHeroFeature && (
                                <span className="ml-1.5 inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-extrabold text-rose-700">
                                  HOT
                                </span>
                              )}
                              {isNewFeature && (
                                <span className="ml-1.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                                  MỚI
                                </span>
                              )}
                            </span>
                          </li>
                        );
                      })}
                    </ul>

                    <button
                      type="button"
                      disabled={creatingPlan !== null || isIncludedInHigherPlan}
                      onClick={() => void handleSelectPaidPlan(code)}
                      className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-55 ${
                        plan.highlighted
                          ? "bg-slate-900 text-white hover:bg-slate-800"
                          : "bg-indigo-600 text-white hover:bg-indigo-700"
                      }`}
                    >
                      {isIncludedInHigherPlan ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <QrCode className="h-4 w-4" />
                      )}
                      {isIncludedInHigherPlan
                        ? "Đã bao gồm trong gói Agency"
                        : isBusy
                          ? "Đang tạo mã QR..."
                          : isCurrent
                            ? `Gia hạn thêm ${selectedMonths} tháng (${formatVnd(quote.finalTotalVnd)})`
                            : quote.proratedCreditVnd > 0
                              ? `Nâng cấp bù trừ ${selectedMonths} tháng (${formatVnd(quote.finalTotalVnd)})`
                              : currentTier === "pro" && code === "agency"
                                ? `Nâng cấp gói Agency ${selectedMonths} tháng (${formatVnd(quote.finalTotalVnd)})`
                                : `Đăng ký ${selectedMonths} tháng (${formatVnd(quote.finalTotalVnd)})`}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="mt-10 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>
            Mọi giao dịch đều ghi nhận giờ đăng ký – giờ hết hạn chính xác đến từng giây và cảnh báo tự động trước 24 giờ hết hạn.
          </span>
        </div>
      </main>

      {/* Guest Login / Sign-Up Prompt Modal */}
      {guestAuthPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-pricing-auth-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setGuestAuthPrompt(null);
            }
          }}
        >
          <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <button
              type="button"
              onClick={() => setGuestAuthPrompt(null)}
              aria-label="Đóng hộp thoại"
              className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-xs">
                <Crown className="h-6 w-6 text-amber-400" />
              </div>
              <h2
                id="guest-pricing-auth-title"
                className="text-lg font-extrabold text-slate-900"
              >
                Đăng nhập để mua gói {PLANS[guestAuthPrompt.planCode].name}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Bạn cần tài khoản SoiSàn để hệ thống tự động kích hoạt gói ngay
                sau khi chuyển khoản VietQR và lưu lịch sử đối soát của shop.
              </p>
            </div>

            {/* Selected Plan Summary Box */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-500">Gói đã chọn:</span>
                <span className="font-extrabold text-slate-900">
                  {PLANS[guestAuthPrompt.planCode].name} ({guestAuthPrompt.months}{" "}
                  tháng)
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-500">
                  Số tiền dự kiến:
                </span>
                <div className="flex items-center gap-1.5 tabular-nums">
                  {guestAuthPrompt.discountPct > 0 && (
                    <span className="text-[11px] text-slate-400 line-through">
                      {formatVnd(guestAuthPrompt.originalTotalVnd)}
                    </span>
                  )}
                  <span className="text-sm font-black text-slate-900">
                    {formatVnd(guestAuthPrompt.finalTotalVnd)}
                  </span>
                </div>
              </div>
              {guestAuthPrompt.discountPct > 0 && (
                <div className="mt-2 flex justify-end">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold text-white ${
                      guestAuthPrompt.isFirstMonthPromo
                        ? "bg-rose-600"
                        : "bg-emerald-600"
                    }`}
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    {guestAuthPrompt.isFirstMonthPromo
                      ? `Ưu đãi -${FIRST_TIME_ONE_MONTH_DISCOUNT_PCT}% tháng đầu cho tài khoản mới`
                      : `Tiết kiệm ${guestAuthPrompt.discountPct}% gói ${guestAuthPrompt.months} tháng`}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <Link
                href={buildLoginHrefForPricingIntent(
                  "login",
                  guestAuthPrompt.planCode,
                  guestAuthPrompt.months
                )}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-slate-800"
              >
                <LogIn className="h-4 w-4" />
                Đăng nhập để mua gói
              </Link>

              <Link
                href={buildLoginHrefForPricingIntent(
                  "signup",
                  guestAuthPrompt.planCode,
                  guestAuthPrompt.months
                )}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
              >
                <UserPlus className="h-4 w-4 text-indigo-600" />
                Chưa có tài khoản? Đăng ký miễn phí
              </Link>

              <button
                type="button"
                onClick={() => setGuestAuthPrompt(null)}
                className="mt-0.5 text-center text-[11px] font-semibold text-slate-500 hover:text-slate-800"
              >
                Để sau, tiếp tục xem bảng giá
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VietQR Checkout Modal */}
      {activeCheckout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vietqr-checkout-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setActiveCheckout(null);
              setCheckoutStaleReason(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="my-auto max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-slate-800" />
                <h3
                  id="vietqr-checkout-modal-title"
                  className="text-sm font-bold text-slate-900"
                >
                  {checkoutWindowPreview?.stackedRenewal
                    ? `Gia hạn ${PLANS[activeCheckout.planCode].name} (+${activeCheckout.billingMonths} tháng)`
                    : `Thanh toán ${PLANS[activeCheckout.planCode].name} (${activeCheckout.billingMonths} tháng)`}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Đóng cửa sổ thanh toán"
                onClick={() => {
                  setActiveCheckout(null);
                  setCheckoutStaleReason(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 text-center">
              {checkoutStaleReason ? (
                <div className="space-y-4 py-4">
                  <AlertTriangle className="mx-auto h-12 w-12 text-amber-500" />
                  <h4 className="text-base font-extrabold text-slate-900">
                    Mã thanh toán cũ đã hết hiệu lực
                  </h4>
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-left text-xs leading-relaxed text-amber-950">
                    {checkoutStaleReason}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCheckout(null);
                      setCheckoutStaleReason(null);
                    }}
                    className="w-full rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    Đóng &amp; chọn lại gói mới
                  </button>
                </div>
              ) : activated ? (
                <div className="space-y-3 py-5">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
                  <h4 className="text-lg font-extrabold text-slate-900">
                    {checkoutWindowPreview?.stackedRenewal
                      ? `Gia hạn ${PLANS[activeCheckout.planCode].name} (+${activeCheckout.billingMonths} tháng) thành công!`
                      : `Kích hoạt ${PLANS[activeCheckout.planCode].name} (${activeCheckout.billingMonths} tháng) thành công!`}
                  </h4>
                  {profile?.planExpiresAt && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                      <div className="mb-1 font-extrabold text-emerald-900">
                        Tổng thời hạn gói:{" "}
                        {
                          inferPlanCycleInfo(
                            profile.planStartedAt,
                            profile.planExpiresAt
                          ).label
                        }
                      </div>
                      <div>
                        Đăng ký lúc:{" "}
                        <strong className="font-mono">
                          {formatExactDateTimeVn(profile.planStartedAt)}
                        </strong>
                      </div>
                      <div className="mt-1">
                        Hạn sử dụng đến:{" "}
                        <strong className="font-mono">
                          {formatExactDateTimeVn(profile.planExpiresAt)}
                        </strong>
                      </div>
                    </div>
                  )}
                  <div className="flex justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveCheckout(null)}
                      className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Đóng để xem lại bảng giá
                    </button>
                    <Link
                      href="/"
                      className="inline-block rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      Bắt đầu soi file ngay
                    </Link>
                  </div>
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
                    className="mx-auto h-56 w-56 rounded-xl border border-slate-200 bg-white object-contain p-2"
                  />

                  <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Chu kỳ đăng ký:</span>
                      <span className="font-bold text-slate-900">
                        {checkoutWindowPreview?.stackedRenewal
                          ? `Gia hạn +${activeCheckout.billingMonths} tháng`
                          : `${activeCheckout.billingMonths} tháng`}
                        {activeCheckout.discountPct > 0 && (
                          <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                            -{activeCheckout.discountPct}%
                          </span>
                        )}
                      </span>
                    </div>
                    {checkoutWindowPreview?.stackedRenewal && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-2 text-[11px] text-emerald-900">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold">
                            Cộng dồn nối tiếp:
                          </span>
                          <span className="font-extrabold">
                            Tổng{" "}
                            {
                              inferPlanCycleInfo(
                                checkoutWindowPreview.startsAtIso,
                                checkoutWindowPreview.endsAtIso
                              ).label
                            }
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-emerald-800">
                          <span>Hạn mới dự kiến:</span>
                          <span className="font-mono font-bold">
                            {formatExactDateTimeVn(
                              checkoutWindowPreview.endsAtIso
                            )}
                          </span>
                        </div>
                      </div>
                    )}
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
                    {activeCheckout.proratedCreditVnd &&
                    activeCheckout.proratedCreditVnd > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Bù trừ gói Pro còn lại:</span>
                        <span className="font-bold text-indigo-700 tabular-nums">
                          -{formatVnd(activeCheckout.proratedCreditVnd)}
                        </span>
                      </div>
                    ) : null}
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
                        onClick={() =>
                          void handleCopyRef(activeCheckout.paymentRef)
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 font-mono text-[11px] font-bold text-white hover:bg-slate-800"
                      >
                        {copiedRef ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            <span>Đã copy!</span>
                          </>
                        ) : (
                          <>
                            <span>{activeCheckout.paymentRef}</span>
                            <Copy className="h-3 w-3" />
                          </>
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
                        Chế độ Cục bộ: bấm nút dưới để test nâng cấp:
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleSimulateLocalPayment()}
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
