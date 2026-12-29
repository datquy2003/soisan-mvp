/**
 * Pure & synchronous helpers for mobile inline edit controls (e.g., tapping a Pencil
 * button on a bottom card to rename a session or edit a shop inline).
 *
 * Key principle: Position the card into the upper-middle safe band SYNCHRONOUSLY
 * BEFORE focusing the newly-mounted input — never run delayed timers or
 * visualViewport.resize scrolls after Safari opens the keyboard (which caused
 * 2-beat stutter / slow-motion wobble).
 */

export const MOBILE_TOUCH_MEDIA_QUERY =
  "(max-width: 767px), (hover: none) and (pointer: coarse)";

export interface PreFocusScrollInput {
  elementTop: number;
  elementHeight: number;
  headerBottom: number;
  viewportHeight: number;
  currentScrollY: number;
  naturalScrollHeight: number;
}

export interface PreFocusScrollPlan {
  shouldScroll: boolean;
  targetScrollY: number;
  neededBodyPaddingBottom: number;
}

/**
 * Estimates the upper-middle safe band above a typical mobile virtual keyboard
 * and computes the exact single synchronous scroll position needed BEFORE focus.
 *
 * Returns `shouldScroll: false` when the element is already comfortably visible
 * in the upper safe band (preventing any unnecessary page movement).
 */
export function computePreFocusScrollPlan(
  input: PreFocusScrollInput
): PreFocusScrollPlan {
  const {
    elementTop,
    elementHeight,
    headerBottom,
    viewportHeight,
    currentScrollY,
    naturalScrollHeight,
  } = input;

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return {
      shouldScroll: false,
      targetScrollY: Math.max(0, currentScrollY),
      neededBodyPaddingBottom: 0,
    };
  }

  // Typical iOS/Android virtual keyboard + accessory/Liquid Glass URL bar occupies ~50% of portrait height
  const estKeyboardHeight = Math.min(
    460,
    Math.max(300, Math.round(viewportHeight * 0.5))
  );
  const safeTop = Math.max(16, Math.round(headerBottom) + 16);
  const safeBottom = Math.max(
    safeTop + 72,
    viewportHeight - estKeyboardHeight - 40
  );

  const available = Math.max(0, safeBottom - safeTop - Math.max(40, elementHeight));
  const targetTop = Math.round(safeTop + available * 0.45);

  // Already dead-center within ±16px -> avoid tiny micro-jitter
  if (Math.abs(elementTop - targetTop) < 16) {
    return {
      shouldScroll: false,
      targetScrollY: Math.max(0, Math.round(currentScrollY)),
      neededBodyPaddingBottom: 0,
    };
  }

  const targetScrollY = Math.max(
    0,
    Math.round(currentScrollY + (elementTop - targetTop))
  );

  if (Math.abs(targetScrollY - currentScrollY) < 12) {
    return {
      shouldScroll: false,
      targetScrollY: Math.max(0, Math.round(currentScrollY)),
      neededBodyPaddingBottom: 0,
    };
  }

  const naturalMaxScrollY = Math.max(0, naturalScrollHeight - viewportHeight);
  const deficit = targetScrollY - naturalMaxScrollY;
  const neededBodyPaddingBottom =
    deficit > 0 ? Math.min(720, Math.ceil(deficit + 48)) : 0;

  return {
    shouldScroll: true,
    targetScrollY,
    neededBodyPaddingBottom,
  };
}

let appliedBodyBottomPadPx = 0;

/**
 * Synchronously repositions the clicked row/card into the upper safe band on mobile/touch
 * devices right BEFORE React mounts & focuses the inline edit input.
 * Does nothing on Desktop PC/Laptop mouse screens.
 */
export function preScrollForMobileInlineEdit(
  triggerEl: HTMLElement | null
): void {
  if (!triggerEl || typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  const isMobileOrTouch =
    typeof window.matchMedia === "function"
      ? window.matchMedia(MOBILE_TOUCH_MEDIA_QUERY).matches
      : window.innerWidth <= 767;
  if (!isMobileOrTouch) return;

  const header = document.querySelector("header");
  const headerRect = header ? header.getBoundingClientRect() : null;
  const headerBottom =
    headerRect && headerRect.bottom > 0 && headerRect.bottom < 220
      ? headerRect.bottom
      : 0;

  const rect = triggerEl.getBoundingClientRect();
  const naturalScrollHeight =
    document.documentElement.scrollHeight - appliedBodyBottomPadPx;

  const plan = computePreFocusScrollPlan({
    elementTop: rect.top,
    elementHeight: rect.height,
    headerBottom,
    viewportHeight: window.innerHeight,
    currentScrollY: window.scrollY,
    naturalScrollHeight,
  });

  if (!plan.shouldScroll) return;

  if (plan.neededBodyPaddingBottom > 0) {
    appliedBodyBottomPadPx = plan.neededBodyPaddingBottom;
    document.body.style.paddingBottom = `${appliedBodyBottomPadPx}px`;
  }

  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  window.scrollTo({
    top: plan.targetScrollY,
    behavior: prefersReducedMotion ? "auto" : "smooth",
  });
}

/**
 * Removes any temporary bottom padding added when starting inline edit on a bottom card.
 */
export function clearPreFocusBottomInset(): void {
  if (typeof document === "undefined") return;
  if (appliedBodyBottomPadPx === 0) return;
  appliedBodyBottomPadPx = 0;
  document.body.style.paddingBottom = "";
}

/**
 * Stable React ref callback that focuses a newly-mounted inline edit input
 * ONLY if it is actually rendered/visible (skipping responsive hidden duplicates)
 * and WITHOUT triggering iOS Safari's erratic synchronous jump-scroll.
 */
export function focusVisibleInputWithoutJump(
  el: HTMLInputElement | HTMLTextAreaElement | null
): void {
  if (!el) return;
  if (typeof document === "undefined") return;
  if (el.offsetParent === null) return;
  if (document.activeElement === el) return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}
