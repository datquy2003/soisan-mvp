"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  computeNextProgress,
  DATA_LOAD_END_EVENT,
  DATA_LOAD_START_EVENT,
  doesRenderedRouteMatchPathname,
  getActiveDataLoadCount,
  NAV_CANCEL_EVENT,
  NAV_PENDING_STATE_EVENT,
  NAV_START_EVENT,
  normalizePathname,
  planRapidNavClick,
  resolveInternalNavTarget,
  resolvePostCommitQueue,
  setNavCoordinatorSnapshot,
  shouldCompleteTopBar,
  shouldSettleInFlightOnRouteChange,
  shouldShowInitialLoadBar,
  type NavPendingStateDetail,
  type NavStartDetail,
  type ResolvedNavTarget,
} from "@/lib/ui/navigation-progress";
import { isUnsavedNavigationGuardActive } from "@/lib/navigation/unsaved-guard";

const STALL_RECOVERY_MS = 8_500;
const DATA_LOAD_SAFETY_MS = 15_000;
const INITIAL_RELOAD_PULSE_MS = 260;
const TRICKLE_INTERVAL_MS = 180;
const COMPLETE_SWEEP_MS = 140;
const COMPLETE_FADE_MS = 180;
const ROUTE_INTEGRITY_CHECK_MS = 160;
const ROUTE_INTEGRITY_CONFIRM_MS = 160;
const ROUTE_HEAL_GUARD_KEY = "soisan_route_heal_guard_v1";
const ROUTE_HEAL_COOLDOWN_MS = 5_000;

function broadcastPendingPathname(
  pendingPathname: string | null,
  inFlight: boolean
) {
  setNavCoordinatorSnapshot({ inFlight, pendingPathname });
  window.dispatchEvent(
    new CustomEvent<NavPendingStateDetail>(NAV_PENDING_STATE_EVENT, {
      detail: { pendingPathname },
    })
  );
}

/**
 * Triggers the subtle 180ms page-enter animation on `<main>` strictly after a
 * client-side pathname transition (never on initial SSR load or F5 reload, so
 * LCP stays untouched and `<AppHeader />` never flickers).
 */
function animateMainOnRouteEnter() {
  const mainEl = document.querySelector("main");
  if (!mainEl) return;

  mainEl.classList.remove("soisan-page-enter");
  // Force reflow only when switching routes so the keyframe restarts cleanly
  void mainEl.getBoundingClientRect();
  mainEl.classList.add("soisan-page-enter");

  const cleanup = () => {
    mainEl.classList.remove("soisan-page-enter");
  };
  mainEl.addEventListener("animationend", cleanup, { once: true });
}

function attemptSelfHealDesyncIfNeeded() {
  if (typeof window === "undefined") return;
  const marker = document
    .querySelector("[data-soisan-route]")
    ?.getAttribute("data-soisan-route");
  if (!marker) return;

  const actualPath = normalizePathname(window.location.pathname);
  if (doesRenderedRouteMatchPathname(marker, actualPath)) return;

  // Guard against any hypothetical reload loop (allow at most 1 self-heal per path per 5s)
  try {
    const raw = window.sessionStorage.getItem(ROUTE_HEAL_GUARD_KEY);
    if (raw) {
      const prev = JSON.parse(raw) as { path?: string; ts?: number };
      if (
        prev.path === actualPath &&
        typeof prev.ts === "number" &&
        Date.now() - prev.ts < ROUTE_HEAL_COOLDOWN_MS
      ) {
        return;
      }
    }
    window.sessionStorage.setItem(
      ROUTE_HEAL_GUARD_KEY,
      JSON.stringify({ path: actualPath, ts: Date.now() })
    );
  } catch {
    // Ignore storage errors and still heal cleanly once
  }

  window.location.replace(window.location.href);
}

export function NavigationProgress() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const searchString = searchParams?.toString() ?? "";
  const normPathname = normalizePathname(pathname);
  const routeKey = searchString ? `${normPathname}?${searchString}` : normPathname;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [completing, setCompleting] = useState(false);

  const activeRef = useRef(false);
  const inFlightRef = useRef<ResolvedNavTarget | null>(null);
  const queuedRef = useRef<ResolvedNavTarget | null>(null);
  const trickleTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const dataSafetyTimerRef = useRef<number | null>(null);
  const reloadPulseTimerRef = useRef<number | null>(null);
  const integrityTimerRef = useRef<number | null>(null);
  const integrityConfirmTimerRef = useRef<number | null>(null);
  const queuedFlushRafRef = useRef<number | null>(null);
  const prevRouteKeyRef = useRef<string | null>(null);
  const prevPathnameRef = useRef<string | null>(null);

  const clearTimers = useCallback(() => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (dataSafetyTimerRef.current !== null) {
      window.clearTimeout(dataSafetyTimerRef.current);
      dataSafetyTimerRef.current = null;
    }
    if (reloadPulseTimerRef.current !== null) {
      window.clearTimeout(reloadPulseTimerRef.current);
      reloadPulseTimerRef.current = null;
    }
  }, []);

  const clearIntegrityTimers = useCallback(() => {
    if (integrityTimerRef.current !== null) {
      window.clearTimeout(integrityTimerRef.current);
      integrityTimerRef.current = null;
    }
    if (integrityConfirmTimerRef.current !== null) {
      window.clearTimeout(integrityConfirmTimerRef.current);
      integrityConfirmTimerRef.current = null;
    }
  }, []);

  const scheduleRouteIntegrityCheck = useCallback(
    (delayMs = ROUTE_INTEGRITY_CHECK_MS) => {
      clearIntegrityTimers();
      integrityTimerRef.current = window.setTimeout(() => {
        if (inFlightRef.current || queuedRef.current) return;
        const marker = document
          .querySelector("[data-soisan-route]")
          ?.getAttribute("data-soisan-route");
        if (
          marker &&
          !doesRenderedRouteMatchPathname(marker, window.location.pathname)
        ) {
          // Confirm once more after a short grace period so an active React commit is never interrupted
          integrityConfirmTimerRef.current = window.setTimeout(() => {
            if (inFlightRef.current || queuedRef.current) return;
            attemptSelfHealDesyncIfNeeded();
          }, ROUTE_INTEGRITY_CONFIRM_MS);
        }
      }, delayMs);
    },
    [clearIntegrityTimers]
  );

  const cancelProgress = useCallback(() => {
    clearTimers();
    if (queuedFlushRafRef.current !== null) {
      window.cancelAnimationFrame(queuedFlushRafRef.current);
      queuedFlushRafRef.current = null;
    }
    activeRef.current = false;
    inFlightRef.current = null;
    queuedRef.current = null;
    setCompleting(false);
    setVisible(false);
    setProgress(0);
    broadcastPendingPathname(null, false);
  }, [clearTimers]);

  const completeBarSweep = useCallback(() => {
    if (!activeRef.current) return;
    clearTimers();
    activeRef.current = false;
    setProgress(100);

    fadeTimerRef.current = window.setTimeout(() => {
      setCompleting(true);
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false);
        setCompleting(false);
        setProgress(0);
      }, COMPLETE_FADE_MS);
    }, COMPLETE_SWEEP_MS);
  }, [clearTimers]);

  const startDataProgress = useCallback(() => {
    // If a route transition is already animating the bar, keep it running without touching route state
    if (inFlightRef.current) return;

    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (reloadPulseTimerRef.current !== null) {
      window.clearTimeout(reloadPulseTimerRef.current);
      reloadPulseTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }

    activeRef.current = true;
    setCompleting(false);
    setVisible(true);
    setProgress((prev) => (prev > 22 && prev < 90 ? prev : 22));

    if (trickleTimerRef.current === null) {
      trickleTimerRef.current = window.setInterval(() => {
        setProgress((prev) => computeNextProgress(prev));
      }, TRICKLE_INTERVAL_MS);
    }

    if (dataSafetyTimerRef.current !== null) {
      window.clearTimeout(dataSafetyTimerRef.current);
    }
    dataSafetyTimerRef.current = window.setTimeout(() => {
      dataSafetyTimerRef.current = null;
      if (!inFlightRef.current) {
        completeBarSweep();
      }
    }, DATA_LOAD_SAFETY_MS);
  }, [completeBarSweep]);

  const finishProgress = useCallback(() => {
    inFlightRef.current = null;
    broadcastPendingPathname(null, false);
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (
      !shouldCompleteTopBar({
        routeInFlight: false,
        activeDataLoads: getActiveDataLoadCount(),
      })
    ) {
      // Page route committed, but async data is still fetching -> seamlessly keep bar running!
      startDataProgress();
      return;
    }
    completeBarSweep();
  }, [completeBarSweep, startDataProgress]);

  const startProgress = useCallback(
    (target: ResolvedNavTarget | null, displayPathnameOverride?: string | null) => {
      clearTimers();
      clearIntegrityTimers();
      activeRef.current = true;
      if (target) {
        inFlightRef.current = target;
      }
      const displayPath =
        displayPathnameOverride !== undefined
          ? displayPathnameOverride
          : (target?.pathname ?? null);

      setCompleting(false);
      setVisible(true);
      setProgress((prev) => (prev > 18 && prev < 90 ? prev : 18));
      broadcastPendingPathname(displayPath, true);

      trickleTimerRef.current = window.setInterval(() => {
        setProgress((prev) => computeNextProgress(prev));
      }, TRICKLE_INTERVAL_MS);

      safetyTimerRef.current = window.setTimeout(() => {
        const desiredTarget = queuedRef.current ?? inFlightRef.current;
        const currentKey = `${normalizePathname(window.location.pathname)}${window.location.search || ""}`;
        cancelProgress();
        // If Next.js silently stalled or swallowed the RSC transition, recover cleanly via hard navigation
        if (desiredTarget && desiredTarget.routeKey !== currentKey) {
          window.location.assign(desiredTarget.routeKey);
        } else {
          scheduleRouteIntegrityCheck(80);
        }
      }, STALL_RECOVERY_MS);
    },
    [cancelProgress, clearIntegrityTimers, clearTimers, scheduleRouteIntegrityCheck]
  );

  // Detect actual client-side route completion, flush queued latest-intent nav cleanly,
  // play subtle `<main>` enter animation, and verify rendered route integrity.
  useEffect(() => {
    if (prevRouteKeyRef.current === null) {
      prevRouteKeyRef.current = routeKey;
      prevPathnameRef.current = normPathname;
      scheduleRouteIntegrityCheck(200);
      return;
    }

    const prevPath = prevPathnameRef.current ?? normPathname;
    const routeChanged = prevRouteKeyRef.current !== routeKey;
    const pathChanged = prevPath !== normPathname;
    prevRouteKeyRef.current = routeKey;
    prevPathnameRef.current = normPathname;

    if (!routeChanged) return;

    const settled = shouldSettleInFlightOnRouteChange({
      prevPathname: prevPath,
      nextPathname: normPathname,
      nextRouteKey: routeKey,
      inFlight: inFlightRef.current,
    });
    if (!settled) return;

    const nextQueued = resolvePostCommitQueue(routeKey, queuedRef.current);
    queuedRef.current = null;

    if (nextQueued) {
      // Flush the user's latest clicked tab sequentially in ONE clean transition!
      inFlightRef.current = nextQueued;
      startProgress(nextQueued, nextQueued.pathname);
      if (queuedFlushRafRef.current !== null) {
        window.cancelAnimationFrame(queuedFlushRafRef.current);
      }
      queuedFlushRafRef.current = window.requestAnimationFrame(() => {
        queuedFlushRafRef.current = null;
        router.push(nextQueued.routeKey);
      });
      return;
    }

    finishProgress();
    scheduleRouteIntegrityCheck(ROUTE_INTEGRITY_CHECK_MS);

    if (pathChanged) {
      const rafId = window.requestAnimationFrame(() => {
        animateMainOnRouteEnter();
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [
    normPathname,
    routeKey,
    router,
    finishProgress,
    startProgress,
    scheduleRouteIntegrityCheck,
  ]);

  // Listen to global internal link clicks, programmatic nav events, and browser Back/Forward
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const targetEl = e.target as HTMLElement | null;
      const anchor = targetEl?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;

      // Guarded header links (unsaved report prompt) invoke dispatchNavStart explicitly after passing guards
      if (anchor.closest('[data-header-nav-guarded="true"]')) return;

      // While an unsaved-session guard is active (e.g. ReconciliationApp on "/"),
      // defer to that guard so a cancelled leave prompt never leaves a stale in-flight state
      // or suppresses subsequent clicks on the same link.
      if (isUnsavedNavigationGuardActive()) return;

      const hasInFlight = inFlightRef.current !== null;
      const resolved = resolveInternalNavTarget({
        hrefAttr: anchor.getAttribute("href"),
        targetAttr: anchor.getAttribute("target"),
        hasDownloadAttr: anchor.hasAttribute("download"),
        ariaDisabled: anchor.getAttribute("aria-disabled"),
        isModifiedClick:
          e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey,
        currentOrigin: window.location.origin,
        currentPathname: window.location.pathname,
        currentSearch: window.location.search,
        allowSameRoute: hasInFlight,
      });

      if (!resolved) return;

      const activeKey = `${normalizePathname(window.location.pathname)}${window.location.search || ""}`;
      const decision = planRapidNavClick(
        {
          activeRouteKey: activeKey,
          inFlight: inFlightRef.current,
          queued: queuedRef.current,
        },
        resolved
      );

      if (decision.action === "noop") return;

      if (decision.shouldPreventDefault) {
        e.preventDefault();
      }

      inFlightRef.current = decision.nextState.inFlight;
      queuedRef.current = decision.nextState.queued;

      if (decision.action === "navigate_now") {
        startProgress(decision.target, decision.displayPendingPathname);
      } else {
        // Already in-flight: keep single Next.js transition running, immediately move visual pending indicator to user's latest clicked tab!
        broadcastPendingPathname(decision.displayPendingPathname, true);
      }
    };

    const handleNavStart = (e: Event) => {
      const detail = (e as CustomEvent<NavStartDetail>).detail;
      if (detail?.pathname && detail?.routeKey) {
        queuedRef.current = null;
        startProgress(
          { pathname: detail.pathname, routeKey: detail.routeKey },
          detail.pathname
        );
      } else {
        startProgress(null, null);
      }
    };

    const handleNavCancel = () => {
      cancelProgress();
    };

    const handleDataLoadStart = () => {
      startDataProgress();
    };

    const handleDataLoadEnd = () => {
      if (
        shouldCompleteTopBar({
          routeInFlight: Boolean(inFlightRef.current),
          activeDataLoads: getActiveDataLoadCount(),
        })
      ) {
        completeBarSweep();
      }
    };

    const handlePopState = () => {
      if (isUnsavedNavigationGuardActive()) return;
      const nextNorm = normalizePathname(window.location.pathname);
      const nextKey = `${nextNorm}${window.location.search || ""}`;
      queuedRef.current = null;
      if (nextNorm !== prevPathnameRef.current) {
        startProgress({ pathname: nextNorm, routeKey: nextKey }, nextNorm);
      }
      scheduleRouteIntegrityCheck(360);
    };

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener(NAV_START_EVENT, handleNavStart);
    window.addEventListener(NAV_CANCEL_EVENT, handleNavCancel);
    window.addEventListener(DATA_LOAD_START_EVENT, handleDataLoadStart);
    window.addEventListener(DATA_LOAD_END_EVENT, handleDataLoadEnd);
    window.addEventListener("popstate", handlePopState);

    // Sync immediately on mount: if a page already started loading data (e.g. F5 / post-login)
    // or if the user just refreshed / landed from /login, show immediate top-bar loading feedback!
    const currentDataLoads = getActiveDataLoadCount();
    let navType: string | null = null;
    let referrerPath: string | null = null;
    try {
      const navEntry = window.performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      navType = navEntry?.type ?? null;
      if (document.referrer) {
        const refUrl = new URL(document.referrer);
        if (refUrl.origin === window.location.origin) {
          referrerPath = refUrl.pathname;
        }
      }
    } catch {
      // Ignore unsupported Performance / URL APIs
    }

    if (currentDataLoads > 0) {
      startDataProgress();
    } else if (
      !activeRef.current &&
      shouldShowInitialLoadBar({
        navigationType: navType,
        referrerPathname: referrerPath,
        activeDataLoads: currentDataLoads,
      })
    ) {
      activeRef.current = true;
      setCompleting(false);
      setVisible(true);
      setProgress(32);
      reloadPulseTimerRef.current = window.setTimeout(() => {
        reloadPulseTimerRef.current = null;
        if (
          shouldCompleteTopBar({
            routeInFlight: Boolean(inFlightRef.current),
            activeDataLoads: getActiveDataLoadCount(),
          })
        ) {
          completeBarSweep();
        }
      }, INITIAL_RELOAD_PULSE_MS);
    }

    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener(NAV_START_EVENT, handleNavStart);
      window.removeEventListener(NAV_CANCEL_EVENT, handleNavCancel);
      window.removeEventListener(DATA_LOAD_START_EVENT, handleDataLoadStart);
      window.removeEventListener(DATA_LOAD_END_EVENT, handleDataLoadEnd);
      window.removeEventListener("popstate", handlePopState);
      if (queuedFlushRafRef.current !== null) {
        window.cancelAnimationFrame(queuedFlushRafRef.current);
        queuedFlushRafRef.current = null;
      }
      clearTimers();
      clearIntegrityTimers();
    };
  }, [
    startProgress,
    startDataProgress,
    completeBarSweep,
    cancelProgress,
    clearTimers,
    clearIntegrityTimers,
    scheduleRouteIntegrityCheck,
  ]);

  if (!visible) return null;

  return (
    <div
      role="progressbar"
      aria-label="Đang tải trang"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      data-nav-progress={completing ? "completing" : "loading"}
      className={`pointer-events-none fixed inset-x-0 top-0 z-[70] h-[2.5px] overflow-hidden transition-opacity duration-200 ${
        completing ? "opacity-0" : "opacity-100"
      }`}
    >
      <div
        className="soisan-nav-progress-bar h-full w-full origin-left bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-500 shadow-[0_0_8px_rgba(16,185,129,0.55)] dark:from-emerald-400 dark:via-teal-400 dark:to-indigo-400"
        style={{
          transform: `scaleX(${Math.max(0.05, Math.min(1, progress / 100))})`,
        }}
      />
    </div>
  );
}
