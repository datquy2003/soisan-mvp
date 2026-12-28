/**
 * Pure helpers for rescuing focused form controls on mobile/touch screens
 * ONLY when actually obstructed by the sticky header or virtual keyboard.
 *
 * Key UX principle: Never move an input that is already cleanly visible,
 * and never fight Safari's native keyboard animation with repeated smooth scrolls.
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
  /** Preferred vertical ratio inside [safeTop, safeBottom] when rescuing an obstructed element */
  targetRatio?: number;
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
 * Computes the vertical scroll delta (px) ONLY when a focused control is actually
 * obstructed by the sticky header (above safeTop) or virtual keyboard/URL bar (below safeBottom).
 *
 * - Returns 0 whenever the element is already fully visible inside [safeTop, safeBottom]
 *   so tapping visible inputs never causes unwanted jumps or wobble.
 * - When obstructed, returns the single clean delta to center it inside [safeTop, safeBottom].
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

  // Tall controls (e.g., multi-row textarea taller than half the safe band):
  // already good if its top (typing cursor area) sits comfortably inside [safeTop, safeBottom - 48].
  if (elementHeight > bandHeight * 0.55) {
    const topAlreadyVisible =
      visualTop >= clampedSafeTop && visualTop <= clampedSafeBottom - 48;
    if (topAlreadyVisible) return 0;
    return Math.round(visualTop - (clampedSafeTop + 12));
  }

  // If the entire control is already cleanly visible between header and keyboard: DO NOTHING!
  if (visualTop >= clampedSafeTop && visualBottom <= clampedSafeBottom) {
    return 0;
  }

  // Obstructed -> place cleanly near the center of the visible safe band in one jump.
  const visualCenterY = visualTop + elementHeight / 2;
  const targetCenterY = clampedSafeTop + bandHeight * targetRatio;
  return Math.round(visualCenterY - targetCenterY);
}

/**
 * Computes the exact minimum extra bottom padding (px) needed on <body> ONLY if
 * the natural document height cannot scroll far enough to reach targetScrollY.
 */
export function computeNeededBodyBottomInset(params: {
  targetScrollY: number;
  naturalScrollHeight: number;
  layoutInnerHeight: number;
}): number {
  const { targetScrollY, naturalScrollHeight, layoutInnerHeight } = params;
  if (
    !Number.isFinite(targetScrollY) ||
    !Number.isFinite(naturalScrollHeight) ||
    !Number.isFinite(layoutInnerHeight) ||
    layoutInnerHeight <= 0
  ) {
    return 0;
  }
  const naturalMaxScrollY = Math.max(0, naturalScrollHeight - layoutInnerHeight);
  const deficit = targetScrollY - naturalMaxScrollY;
  if (deficit <= 0) return 0;
  return Math.min(600, Math.ceil(deficit + 32));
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
