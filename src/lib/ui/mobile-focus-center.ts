/**
 * Pure helpers for centering focused form controls on mobile/touch screens
 * inside the visible band between the sticky header and the virtual keyboard.
 *
 * Kept framework-agnostic so every calculation is deterministic and unit-tested.
 */

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "range",
  "file",
  "hidden",
  "color",
  "submit",
  "button",
  "reset",
  "image",
]);

export const MOBILE_FOCUS_MEDIA_QUERY =
  "(max-width: 767px), (hover: none) and (pointer: coarse)";

export interface FocusScrollCalcInput {
  /** Element top edge from getBoundingClientRect() (layout viewport coords) */
  elementTop: number;
  /** Element height from getBoundingClientRect() */
  elementHeight: number;
  /** visualViewport.offsetTop (0 when not panned) */
  viewportOffsetTop: number;
  /** visualViewport.height (visible area above keyboard) */
  viewportHeight: number;
  /** Top boundary inside visualViewport to stay clear of (e.g. sticky header bottom or modal top) */
  safeTop: number;
  /** Bottom boundary inside visualViewport to stay clear of (e.g. keyboard accessory / Safari URL pill) */
  safeBottom: number;
  /** Preferred vertical ratio inside [safeTop, safeBottom] (0.45 = slightly above dead-center) */
  targetRatio?: number;
  /** Minimum offset in px before scrolling to avoid micro-jitter */
  deadbandPx?: number;
}

/**
 * Checks whether an element is an interactive text/number/date/select entry control
 * that opens a virtual keyboard or native picker on mobile devices.
 */
export function isMobileFocusEntryElement(
  el: EventTarget | null
): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  if (!el || typeof el !== "object") return false;
  const node = el as {
    tagName?: string;
    disabled?: boolean;
    readOnly?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  if (node.disabled || node.readOnly) return false;
  const tag = node.tagName?.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const rawType = (node.getAttribute?.("type") || "text").trim().toLowerCase();
  return !NON_TEXT_INPUT_TYPES.has(rawType);
}

/**
 * Computes the vertical scroll delta (px) needed to place a focused form control
 * comfortably inside the visible band between sticky header and mobile keyboard.
 *
 * - Positive delta: scroll down (moves element up out from behind keyboard).
 * - Negative delta: scroll up (moves element down out from behind sticky header).
 * - 0: element is already within the comfortable deadband.
 */
export function computeFocusCenterScrollDelta(
  input: FocusScrollCalcInput
): number {
  const {
    elementTop,
    elementHeight,
    viewportOffsetTop,
    viewportHeight,
    safeTop,
    safeBottom,
    targetRatio = 0.45,
    deadbandPx = 22,
  } = input;

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;

  const clampedSafeTop = Math.max(0, safeTop);
  const clampedSafeBottom = Math.max(
    clampedSafeTop + 48,
    Math.min(viewportHeight, safeBottom)
  );
  const bandHeight = clampedSafeBottom - clampedSafeTop;

  const visualTop = elementTop - viewportOffsetTop;
  const visualBottom = visualTop + elementHeight;

  // For tall controls (e.g., multi-row textarea taller than half the safe band),
  // align the top of the control cleanly below safeTop so the cursor start is visible.
  if (elementHeight > bandHeight * 0.55) {
    const targetTop = clampedSafeTop + 12;
    const delta = visualTop - targetTop;
    return Math.abs(delta) <= deadbandPx ? 0 : Math.round(delta);
  }

  const visualCenterY = visualTop + elementHeight / 2;
  const targetCenterY = clampedSafeTop + bandHeight * targetRatio;
  const delta = visualCenterY - targetCenterY;

  // Always move if partially clipped by header or keyboard/toolbar, even within deadband.
  const isObstructed =
    visualTop < clampedSafeTop || visualBottom > clampedSafeBottom;
  if (!isObstructed && Math.abs(delta) <= deadbandPx) {
    return 0;
  }

  return Math.round(delta);
}

/**
 * Computes temporary extra bottom padding (px) on <body> while a form control is
 * focused on mobile so inputs near the bottom of the page can scroll into center view.
 */
export function computeKeyboardBottomInset(
  layoutInnerHeight: number,
  visualViewportHeight: number
): number {
  if (
    !Number.isFinite(layoutInnerHeight) ||
    !Number.isFinite(visualViewportHeight) ||
    layoutInnerHeight <= 0 ||
    visualViewportHeight <= 0
  ) {
    return 0;
  }

  const keyboardDelta = layoutInnerHeight - visualViewportHeight;
  if (keyboardDelta > 120) {
    // iOS Safari (visualViewport shrinks while layout viewport stays full height):
    // give enough scroll runway to lift bottom-most cards cleanly to visual center.
    return Math.min(600, Math.round(keyboardDelta + 180));
  }

  // Android Chrome / browsers that resize layout viewport together with keyboard,
  // or before iOS keyboard finishes animating: ensure bottom-most card can reach center.
  return Math.min(340, Math.max(160, Math.round(visualViewportHeight * 0.42)));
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
  // Skip hidden responsive duplicates (e.g. hidden md:block vs md:hidden)
  if (el.offsetParent === null) return;
  if (document.activeElement === el) return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}
