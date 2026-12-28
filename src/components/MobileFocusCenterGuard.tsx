"use client";

import { useEffect } from "react";
import {
  computeFocusCenterScrollDelta,
  computeNeededBodyBottomInset,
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
  while (
    parent &&
    parent !== document.body &&
    parent !== document.documentElement
  ) {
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
  if (el.closest('[role="dialog"], [aria-modal="true"], .fixed')) {
    return 12;
  }
  const header = document.querySelector("header");
  if (!header) return 16;
  const rect = header.getBoundingClientRect();
  if (rect.height <= 0 || rect.bottom <= viewportOffsetTop) return 16;
  const visibleBottom = rect.bottom - viewportOffsetTop;
  if (visibleBottom <= 0 || visibleBottom > 220) return 16;
  return Math.round(visibleBottom) + 16;
}

/**
 * Single-shot, zero-wobble mobile focus rescue guard:
 * - Waits ONCE until the mobile keyboard finishes opening (debounced visualViewport.resize
 *   or single settle timer) — never fights Safari mid-animation.
 * - Does NOTHING if the focused input is already cleanly visible between <AppHeader> and keyboard.
 * - Only if genuinely obstructed, performs ONE single clean instant scroll (`behavior: "auto"`)
 *   and locks for the rest of that focus session so it can never bounce or shake.
 * - Completely inactive on Desktop PC/Laptop mouse viewports.
 */
export function MobileFocusCenterGuard() {
  useEffect(() => {
    let activeEl: HTMLElement | null = null;
    let settledForFocus = false;
    let userTookControl = false;
    let settleTimer: number | null = null;
    let cleanupInsetTimer: number | null = null;
    let appliedBodyPadPx = 0;

    const clearSettleTimer = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    const setBodyKeyboardInset = (px: number) => {
      const next = Math.max(0, Math.round(px));
      if (next === appliedBodyPadPx) return;
      appliedBodyPadPx = next;
      document.body.style.paddingBottom = next > 0 ? `${next}px` : "";
    };

    const adjustOnceIfObstructed = () => {
      clearSettleTimer();
      if (!activeEl || settledForFocus || userTookControl) return;
      if (!document.contains(activeEl) || document.activeElement !== activeEl) {
        return;
      }
      if (!isMobileOrTouchViewport()) return;

      // Mark settled immediately so this focus session NEVER triggers a second scroll or wobble.
      settledForFocus = true;

      const vv = window.visualViewport;
      const viewportOffsetTop = vv ? vv.offsetTop : 0;
      const viewportHeight = vv ? vv.height : window.innerHeight;
      const elRect = activeEl.getBoundingClientRect();
      if (elRect.width === 0 && elRect.height === 0) return;

      const isInsideFixedOverlay = Boolean(
        activeEl.closest('[role="dialog"], [aria-modal="true"], .fixed')
      );
      const scrollContainer = findVerticalScrollContainer(activeEl);

      if (scrollContainer) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const safeTop = Math.max(
          containerRect.top - viewportOffsetTop + 12,
          12
        );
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
          scrollContainer.scrollTo({ top: nextTop, behavior: "auto" });
        }
        return;
      }

      if (isInsideFixedOverlay) return;

      const safeTop = measureStickyHeaderBottom(activeEl, viewportOffsetTop);
      // Reserve bottom clearance for iOS keyboard accessory bar & Liquid Glass URL pill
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

      const targetScrollY = Math.max(0, window.scrollY + delta);
      const naturalScrollHeight =
        document.documentElement.scrollHeight - appliedBodyPadPx;
      const neededPad = computeNeededBodyBottomInset({
        targetScrollY,
        naturalScrollHeight,
        layoutInnerHeight: window.innerHeight,
      });
      if (neededPad > 0) {
        setBodyKeyboardInset(neededPad);
      }

      if (Math.abs(targetScrollY - window.scrollY) >= 8) {
        window.scrollTo({ top: targetScrollY, behavior: "auto" });
      }
    };

    const scheduleSingleSettleCheck = (delayMs: number) => {
      if (!activeEl || settledForFocus || userTookControl) return;
      clearSettleTimer();
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        adjustOnceIfObstructed();
      }, delayMs);
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isMobileOrTouchViewport()) return;
      if (!isMobileFocusEntryElement(event.target)) return;

      if (cleanupInsetTimer !== null) {
        window.clearTimeout(cleanupInsetTimer);
        cleanupInsetTimer = null;
      }

      activeEl = event.target;
      settledForFocus = false;
      userTookControl = false;

      // Single settled check after iOS/Android keyboard animation completes (zero mid-flight fighting)
      scheduleSingleSettleCheck(360);
    };

    const onFocusOut = () => {
      clearSettleTimer();
      if (cleanupInsetTimer !== null) {
        window.clearTimeout(cleanupInsetTimer);
      }
      cleanupInsetTimer = window.setTimeout(() => {
        cleanupInsetTimer = null;
        if (!isMobileFocusEntryElement(document.activeElement)) {
          activeEl = null;
          settledForFocus = false;
          userTookControl = false;
          setBodyKeyboardInset(0);
        }
      }, 220);
    };

    const onVisualViewportResize = () => {
      if (!activeEl || settledForFocus || userTookControl) return;
      if (!isMobileOrTouchViewport()) return;
      // Debounce: wait 140ms after the LAST resize event of the keyboard animation, then check ONCE.
      scheduleSingleSettleCheck(140);
    };

    const onManualScrollIntent = () => {
      if (activeEl) {
        userTookControl = true;
        clearSettleTimer();
      }
    };

    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("touchmove", onManualScrollIntent, {
      passive: true,
    });
    window.addEventListener("wheel", onManualScrollIntent, { passive: true });
    window.visualViewport?.addEventListener("resize", onVisualViewportResize);

    return () => {
      clearSettleTimer();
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
