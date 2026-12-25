"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  computeNextProgress,
  NAV_CANCEL_EVENT,
  NAV_PENDING_STATE_EVENT,
  NAV_START_EVENT,
  normalizePathname,
  resolveInternalNavTarget,
  type NavPendingStateDetail,
  type NavStartDetail,
} from "@/lib/ui/navigation-progress";

const SAFETY_TIMEOUT_MS = 12_000;
const TRICKLE_INTERVAL_MS = 180;
const COMPLETE_SWEEP_MS = 140;
const COMPLETE_FADE_MS = 180;

function broadcastPendingPathname(pendingPathname: string | null) {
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

export function NavigationProgress() {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const searchString = searchParams?.toString() ?? "";
  const routeKey = searchString
    ? `${normalizePathname(pathname)}?${searchString}`
    : normalizePathname(pathname);

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [completing, setCompleting] = useState(false);

  const activeRef = useRef(false);
  const trickleTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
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
  }, []);

  const cancelProgress = useCallback(() => {
    clearTimers();
    activeRef.current = false;
    setCompleting(false);
    setVisible(false);
    setProgress(0);
    broadcastPendingPathname(null);
  }, [clearTimers]);

  const finishProgress = useCallback(() => {
    if (!activeRef.current) {
      broadcastPendingPathname(null);
      return;
    }
    clearTimers();
    activeRef.current = false;
    setProgress(100);
    broadcastPendingPathname(null);

    fadeTimerRef.current = window.setTimeout(() => {
      setCompleting(true);
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false);
        setCompleting(false);
        setProgress(0);
      }, COMPLETE_FADE_MS);
    }, COMPLETE_SWEEP_MS);
  }, [clearTimers]);

  const startProgress = useCallback(
    (targetPathname: string | null) => {
      clearTimers();
      activeRef.current = true;
      setCompleting(false);
      setVisible(true);
      setProgress((prev) => (prev > 18 && prev < 90 ? prev : 18));
      broadcastPendingPathname(targetPathname);

      trickleTimerRef.current = window.setInterval(() => {
        setProgress((prev) => computeNextProgress(prev));
      }, TRICKLE_INTERVAL_MS);

      safetyTimerRef.current = window.setTimeout(() => {
        cancelProgress();
      }, SAFETY_TIMEOUT_MS);
    },
    [cancelProgress, clearTimers]
  );

  // Detect actual client-side route completion & play subtle `<main>` enter animation
  useEffect(() => {
    const normPath = normalizePathname(pathname);
    if (prevRouteKeyRef.current === null) {
      prevRouteKeyRef.current = routeKey;
      prevPathnameRef.current = normPath;
      return;
    }

    const routeChanged = prevRouteKeyRef.current !== routeKey;
    const pathChanged = prevPathnameRef.current !== normPath;
    prevRouteKeyRef.current = routeKey;
    prevPathnameRef.current = normPath;

    if (!routeChanged) return;

    finishProgress();

    if (pathChanged) {
      const rafId = window.requestAnimationFrame(() => {
        animateMainOnRouteEnter();
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [pathname, routeKey, finishProgress]);

  // Listen to global internal link clicks, programmatic nav events, and browser Back/Forward
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const anchor = targetEl?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;

      // Guarded header links (unsaved report prompt) invoke dispatchNavStart explicitly after passing guards
      if (anchor.closest('[data-header-nav-guarded="true"]')) return;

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
      });

      if (resolved) {
        startProgress(resolved.pathname);
      }
    };

    const handleNavStart = (e: Event) => {
      const detail = (e as CustomEvent<NavStartDetail>).detail;
      startProgress(detail?.pathname ?? null);
    };

    const handleNavCancel = () => {
      cancelProgress();
    };

    const handlePopState = () => {
      const nextNorm = normalizePathname(window.location.pathname);
      if (nextNorm !== prevPathnameRef.current) {
        startProgress(nextNorm);
      }
    };

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener(NAV_START_EVENT, handleNavStart);
    window.addEventListener(NAV_CANCEL_EVENT, handleNavCancel);
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener(NAV_START_EVENT, handleNavStart);
      window.removeEventListener(NAV_CANCEL_EVENT, handleNavCancel);
      window.removeEventListener("popstate", handlePopState);
      clearTimers();
    };
  }, [startProgress, cancelProgress, clearTimers]);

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
