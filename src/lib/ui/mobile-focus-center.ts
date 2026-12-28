/**
 * Stable React ref callback that focuses a newly-mounted edit input
 * ONLY if it is actually rendered/visible (skipping responsive hidden duplicates
 * such as `hidden md:block` vs `md:hidden`) and without forcing a jarring
 * synchronous browser jump-scroll.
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
