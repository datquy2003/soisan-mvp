"use client";

import { useEffect } from "react";
import {
  computeFocusCenterScrollDelta,
  computeKeyboardBottomInset,
  isMobileFocusEntryElement,
  MOBILE_FOCUS_MEDIA_QUERY,
} from "@/lib/ui/mobile-focus-center";

function isMobileOrTouchViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(MOBILE_FOCUS_MEDIA_QUERY).matches;
  }
  return window.innerWidth <= 767;
}

function findVerticalScrollContainer(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      parent.scrollHeight > parent.clientHeight + 2
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function measureStickyHeaderBottom(
  el: HTMLElement,
  viewportOffsetTop: number
): number {
  // Inside a fixed modal/drawer rendered above AppHeader, don't subtract header height.
  if (el.closest('[role="dialog"], [aria-modal="true"], .fixed')) {
    return 12;
  }
  const header = document.querySelector("header");
  if (!header) return 16;
  const rect = header.getBoundingClientRect();
  if (rect.height <= 0 || rect.bottom <= viewportOffsetTop) return 16;
  // Only count sticky header when it sits near the top of the visible viewport.
  const visibleBottom = rect.bottom - viewportOffsetTop;
  if (visibleBottom <= 0 || visibleBottom > 220) return 16;
  return Math.round(visibleBottom) + 16;
}

/**
 * Site-wide mobile UX guard:
 * When a user focuses any editable <input>, <textarea>, or <select> on mobile/touch,
 * keeps temporary bottom scroll runway while the keyboard is open and smoothly centers
 * the active control in the visible band between <AppHeader> and the mobile keyboard.
 *
 * - Completely inactive on Desktop PC/Laptop mouse viewports.
 * - Immediately yields if the user manually scrolls (touchmove / wheel).
 */
export function MobileFocusCenterGuard() {
  useEffect(() => {
    let activeEl: HTMLElement | null = null;
    let userTookControl = false;
    let timers: number[] = [];
    let cleanupInsetTimer: number | null = null;
    let rafId: number | null = null;

    const clearTimers = () => {
      for (const id of timers) window.clearTimeout(id);
      timers = [];
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const setBodyKeyboardInset = (px: number) => {
      if (px > 0) {
        document.body.style.paddingBottom = `${px}px`;
      } else {
        document.body.style.paddingBottom = "";
      }
    };

    const applyBottomRunway = () => {
      if (!activeEl || !isMobileOrTouchViewport()) return;
      // Don't pad <body> when scrolling inside an isolated fixed modal/drawer container.
      if (activeEl.closest('[role="dialog"], [aria-modal="true"], .fixed')) {
        setBodyKeyboardInset(0);
        return;
      }
      const modalContainer = findVerticalScrollContainer(activeEl);
      if (modalContainer) return;
      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : window.innerHeight;
      const inset = computeKeyboardBottomInset(window.innerHeight, vvHeight);
      setBodyKeyboardInset(inset);
    };

    const centerActiveElement = (instant = false) => {
      if (!activeEl || userTookControl) return;
      if (!document.contains(activeEl) || document.activeElement !== activeEl) {
        return;
      }
      if (!isMobileOrTouchViewport()) return;

      applyBottomRunway();

      const vv = window.visualViewport;
      const viewportOffsetTop = vv ? vv.offsetTop : 0;
      const viewportHeight = vv ? vv.height : window.innerHeight;
      const elRect = activeEl.getBoundingClientRect();
      if (elRect.width === 0 && elRect.height === 0) return;

      const prefersReducedMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const behavior: ScrollBehavior =
        instant || prefersReducedMotion ? "auto" : "smooth";

      const scrollContainer = findVerticalScrollContainer(activeEl);
      if (scrollContainer) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const safeTop = Math.max(containerRect.top - viewportOffsetTop + 12, 12);
        const safeBottom = Math.min(
          containerRect.bottom - viewportOffsetTop - 12,
          viewportHeight - 56
        );
        const delta = computeFocusCenterScrollDelta({
          elementTop: elRect.top,
          elementHeight: elRect.height,
          viewportOffsetTop,
          viewportHeight,
          safeTop,
          safeBottom,
        });
        if (delta === 0) return;
        const maxTop = Math.max(
          0,
          scrollContainer.scrollHeight - scrollContainer.clientHeight
        );
        const nextTop = Math.min(
          maxTop,
          Math.max(0, scrollContainer.scrollTop + delta)
        );
        if (Math.abs(nextTop - scrollContainer.scrollTop) >= 8) {
          scrollContainer.scrollTo({ top: nextTop, behavior });
        }
        return;
      }

      const safeTop = measureStickyHeaderBottom(activeEl, viewportOffsetTop);
      // Reserve bottom clearance for iOS keyboard accessory bar & Liquid Glass floating URL pill
      const safeBottom = viewportHeight - 72;
      const delta = computeFocusCenterScrollDelta({
        elementTop: elRect.top,
        elementHeight: elRect.height,
        viewportOffsetTop,
        viewportHeight,
        safeTop,
        safeBottom,
      });
      if (delta === 0) return;
      const nextY = Math.max(0, window.scrollY + delta);
      if (Math.abs(nextY - window.scrollY) >= 8) {
        window.scrollTo({ top: nextY, behavior });
      }
    };

    const scheduleCenterPasses = () => {
      clearTimers();
      // Pass 1: quick alignment after initial layout/focus
      timers.push(
        window.setTimeout(() => centerActiveElement(false), 80)
      );
      // Pass 2: mid-flight adjustment as keyboard finishes animating
      timers.push(
        window.setTimeout(() => centerActiveElement(false), 260)
      );
      // Pass 3: final settle pass for slower iOS/WebView keyboard transitions (no-op if already centered)
      timers.push(
        window.setTimeout(() => centerActiveElement(false), 480)
      );
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isMobileOrTouchViewport()) return;
      if (!isMobileFocusEntryElement(event.target)) return;

      if (cleanupInsetTimer !== null) {
        window.clearTimeout(cleanupInsetTimer);
        cleanupInsetTimer = null;
      }

      activeEl = event.target;
      userTookControl = false;
      applyBottomRunway();
      scheduleCenterPasses();
    };

    const onFocusOut = () => {
      clearTimers();
      if (cleanupInsetTimer !== null) {
        window.clearTimeout(cleanupInsetTimer);
      }
      // Wait briefly so switching directly between two fields keeps scroll runway stable
      cleanupInsetTimer = window.setTimeout(() => {
        cleanupInsetTimer = null;
        if (!isMobileFocusEntryElement(document.activeElement)) {
          activeEl = null;
          userTookControl = false;
          setBodyKeyboardInset(0);
        }
      }, 220);
    };

    const onVisualViewportResize = () => {
      if (!activeEl || userTookControl) return;
      if (!isMobileOrTouchViewport()) return;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        centerActiveElement(false);
      });
    };

    const onManualScrollIntent = () => {
      if (activeEl) {
        userTookControl = true;
        clearTimers();
      }
    };

    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("touchmove", onManualScrollIntent, { passive: true });
    window.addEventListener("wheel", onManualScrollIntent, { passive: true });
    window.visualViewport?.addEventListener("resize", onVisualViewportResize);

    return () => {
      clearTimers();
      if (cleanupInsetTimer !== null) {
        window.clearTimeout(cleanupInsetTimer);
      }
      setBodyKeyboardInset(0);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("touchmove", onManualScrollIntent);
      window.removeEventListener("wheel", onManualScrollIntent);
      window.visualViewport?.removeEventListener(
        "resize",
        onVisualViewportResize
      );
    };
  }, []);

  return null;
}
