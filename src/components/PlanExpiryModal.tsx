"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Clock, AlertTriangle, X, ArrowRight, ShieldAlert } from "lucide-react";
import type { UserProfile } from "@/lib/db/types";
import {
  invalidateBillingAndProfileCache,
  invalidateEntitlementDataCaches,
  setCachedProfile,
} from "@/lib/db/audit-service";
import {
  evaluatePlanExpiry,
  EXPIRY_WARNING_THRESHOLD_MS,
  formatExactDateTimeVn,
  formatRemainingDurationVn,
  PLANS,
} from "@/lib/payments/vietqr";

interface PlanExpiryModalProps {
  profile: UserProfile | null;
}

export function PlanExpiryModal({ profile }: PlanExpiryModalProps) {
  const pathname = usePathname();
  const [now, setNow] = useState<Date>(() => new Date());
  const [dismissedModal, setDismissedModal] = useState(false);
  const [justExpiredPlanName, setJustExpiredPlanName] = useState<string | null>(
    null
  );
  const syncedExpiryKeyRef = useRef<string | null>(null);
  const syncRetryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (syncRetryTimerRef.current !== null) {
        window.clearTimeout(syncRetryTimerRef.current);
      }
    };
  }, []);

  // Tick every 1s inside the final 2 minutes (e.g. 10s / 1m QA countdowns) and every 30s otherwise,
  // PLUS schedule an exact-millisecond timeout right at planExpiresAt so expiry triggers to the exact second!
  useEffect(() => {
    setNow(new Date());

    let intervalMs = 30_000;
    let exactTimer: number | null = null;
    if (
      profile &&
      profile.role !== "superadmin" &&
      profile.planTier !== "free" &&
      profile.planExpiresAt
    ) {
      const msLeft = new Date(profile.planExpiresAt).getTime() - Date.now();
      if (msLeft > 0 && msLeft <= 120_000) {
        intervalMs = 1_000;
      }
      if (msLeft > 0 && msLeft <= EXPIRY_WARNING_THRESHOLD_MS) {
        exactTimer = window.setTimeout(() => {
          setNow(new Date());
        }, msLeft + 250);
      }
    }

    const interval = window.setInterval(() => {
      setNow(new Date());
    }, intervalMs);

    return () => {
      window.clearInterval(interval);
      if (exactTimer !== null) window.clearTimeout(exactTimer);
    };
  }, [profile]);

  useEffect(() => {
    if (!profile?.planExpiresAt) return;
    try {
      const key = `soisan_expiry_popup_dismissed_${profile.planExpiresAt}`;
      if (window.sessionStorage.getItem(key) === "1") {
        setDismissedModal(true);
      } else {
        setDismissedModal(false);
      }
    } catch {
      // Ignore storage errors
    }
  }, [profile?.planExpiresAt]);

  // Real-time automatic downgrade the exact second a paid plan expires while user is active
  const evalState =
    profile && profile.role !== "superadmin" && profile.planExpiresAt
      ? evaluatePlanExpiry({
          planTier: profile.planTier,
          role: profile.role,
          planExpiresAt: profile.planExpiresAt,
          now,
        })
      : null;

  // Clear stale red "just expired" strip immediately if user signs out OR upgrades/renews back to a paid plan!
  useEffect(() => {
    if (!profile) {
      setJustExpiredPlanName(null);
      syncedExpiryKeyRef.current = null;
      return;
    }
    if (
      profile.planTier !== "free" &&
      (!evalState || !evalState.isExpired)
    ) {
      setJustExpiredPlanName(null);
    }
  }, [profile, evalState]);

  useEffect(() => {
    if (
      !profile ||
      !evalState ||
      !evalState.isExpired ||
      profile.planTier === "free" ||
      !profile.planExpiresAt
    ) {
      return;
    }

    const expiryKey = `${profile.id}:${profile.planExpiresAt}`;
    if (syncedExpiryKeyRef.current === expiryKey) return;
    syncedExpiryKeyRef.current = expiryKey;

    const expiredLabel = PLANS[profile.planTier].name;
    setJustExpiredPlanName(expiredLabel);

    // 1. Immediately downgrade in-memory profile & notify Header + active pages in 0ms
    const downgraded: UserProfile = {
      ...profile,
      planTier: "free",
      monthlyOrderLimit: PLANS.free.monthlyOrderLimit,
      planStartedAt: null,
      planExpiresAt: null,
    };
    invalidateBillingAndProfileCache();
    setCachedProfile(downgraded);

    // 2. Persist exact downgrade to PostgreSQL (profiles + subscriptions status='expired').
    // If the user's device clock is slightly ahead of server UTC (up to 15s), schedule one
    // exact retry using the server's reported msRemaining so DB ALWAYS flips cleanly to Free!
    const syncToDb = (allowRetry: boolean) => {
      void fetch("/api/subscriptions/sync-expiry", {
        method: "POST",
        cache: "no-store",
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { synced?: boolean; msRemaining?: number | null } | null) => {
          if (data?.synced) {
            invalidateEntitlementDataCaches();
            window.dispatchEvent(new CustomEvent("soisan-entitlements-synced"));
            return;
          }
          if (
            allowRetry &&
            data &&
            data.synced === false &&
            typeof data.msRemaining === "number" &&
            data.msRemaining > 0 &&
            data.msRemaining <= 15_000
          ) {
            if (syncRetryTimerRef.current !== null) {
              window.clearTimeout(syncRetryTimerRef.current);
            }
            syncRetryTimerRef.current = window.setTimeout(() => {
              syncToDb(false);
            }, data.msRemaining + 400);
          }
        })
        .catch(() => undefined);
    };
    syncToDb(true);
  }, [profile, evalState]);

  const is24hPopupVisible = Boolean(
    !justExpiredPlanName &&
      profile &&
      evalState &&
      evalState.shouldShow24hWarning &&
      evalState.msRemaining !== null &&
      profile.planExpiresAt &&
      !dismissedModal &&
      pathname !== "/pricing"
  );

  // Allow dismissing 24h warning popup via Escape key
  useEffect(() => {
    if (!is24hPopupVisible || !profile?.planExpiresAt) return;
    const expiryKey = `soisan_expiry_popup_dismissed_${profile.planExpiresAt}`;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDismissedModal(true);
        try {
          window.sessionStorage.setItem(expiryKey, "1");
        } catch {
          // Ignore storage errors
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [is24hPopupVisible, profile?.planExpiresAt]);

  // Show expired confirmation strip if plan just expired during this live session
  if (justExpiredPlanName) {
    return (
      <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-950">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
            <span>
              Gói <strong>{justExpiredPlanName}</strong> của bạn đã hết hạn — tài khoản đã chuyển về gói{" "}
              <strong>Miễn phí (Free)</strong> (các gian hàng &amp; kỳ vượt hạn mức được tạm khóa an toàn trên Cloud).
            </span>
          </div>
          <div className="flex items-center gap-2">
            {pathname !== "/pricing" && (
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
              >
                Gia hạn lại ngay
                <ArrowRight className="h-3 w-3" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setJustExpiredPlanName(null)}
              aria-label="Đóng thông báo hết hạn"
              className="rounded-lg p-1 text-rose-600 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    !profile ||
    !evalState ||
    !evalState.shouldShow24hWarning ||
    evalState.msRemaining === null ||
    !profile.planExpiresAt
  ) {
    return null;
  }

  const planName = PLANS[profile.planTier].name;
  const remainingText = formatRemainingDurationVn(evalState.msRemaining);
  const exactExpiryText = formatExactDateTimeVn(profile.planExpiresAt);

  const handleDismiss = () => {
    setDismissedModal(true);
    try {
      const key = `soisan_expiry_popup_dismissed_${profile.planExpiresAt}`;
      window.sessionStorage.setItem(key, "1");
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <>
      {/* Compact countdown strip under header */}
      <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Gói <strong>{planName}</strong> sắp hết hạn sau{" "}
              <strong className="tabular-nums text-rose-600">{remainingText}</strong> (lúc{" "}
              <strong>{exactExpiryText}</strong>).
            </span>
          </div>
          {pathname !== "/pricing" && (
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
            >
              Gia hạn ngay (+Tặng 3 ngày miễn phí)
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      </div>

      {/* 1-day before expiry Popup Modal (rendered in document.body to avoid header backdrop-filter clipping) */}
      {!dismissedModal &&
        pathname !== "/pricing" &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-expiry-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) handleDismiss();
            }}
            className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
          >
            <div className="my-auto max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50 px-5 py-4">
                <div className="flex items-center gap-2 text-amber-900">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                  <h3
                    id="plan-expiry-modal-title"
                    className="text-sm font-extrabold"
                  >
                    Thông báo: Gói cước sắp hết hạn trong chưa đầy 24 giờ!
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Đóng thông báo sắp hết hạn"
                  className="rounded-lg p-1 text-amber-700 hover:bg-amber-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4 p-6 text-xs text-slate-600">
                <p className="leading-relaxed">
                  Gói <strong className="text-slate-900">{planName}</strong> của bạn sẽ hết hạn sau{" "}
                  <strong className="tabular-nums text-rose-600">{remainingText}</strong>.
                </p>

                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  {profile.planStartedAt && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Đăng ký lúc:</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {formatExactDateTimeVn(profile.planStartedAt)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Hết hạn chính xác lúc:</span>
                    <span className="font-mono font-bold text-rose-600">
                      {exactExpiryText}
                    </span>
                  </div>
                </div>

                <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11px] font-medium text-emerald-900">
                  🎁 <strong>Quà thưởng gia hạn đúng hạn:</strong> Gia hạn ngay trong khung 24h trước khi hết giờ bạn sẽ được{" "}
                  <strong className="text-emerald-700">TẶNG THÊM +3 NGÀY SỬ DỤNG MIỄN PHÍ</strong>{" "}
                  (cộng dồn nối tiếp vào giờ hết hạn hiện tại, không mất bất kỳ phút nào + giảm thêm tới <strong>25%</strong> gói 3/6/12 tháng)!
                </p>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Nhắc lại sau
                  </button>
                  <Link
                    href="/pricing"
                    onClick={handleDismiss}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800"
                  >
                    Gia hạn ngay
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
