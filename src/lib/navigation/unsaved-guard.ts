export const UNSAVED_HISTORY_GUARD_KEY = "__soisanUnsavedGuard";
export const UNSAVED_GUARD_INTERCEPT_EVENT = "soisan-unsaved-guard-intercept";

let unsavedNavigationGuardActive = false;

/**
 * Tracks whether an active unsaved-session navigation guard (e.g. ReconciliationApp on "/")
 * is currently intercepting anchor clicks & popstate events. NavigationProgress checks this
 * synchronously so it never starts a conflicting in-flight transition or 8.5s stall timer
 * before the user confirms leaving.
 */
export function setUnsavedNavigationGuardActive(active: boolean): void {
  unsavedNavigationGuardActive = active;
}

export function isUnsavedNavigationGuardActive(): boolean {
  return unsavedNavigationGuardActive;
}

/**
 * Broadcasts that the unsaved-session guard just intercepted an anchor click,
 * allowing open floating popovers (e.g. upgrade tooltips) to dismiss cleanly
 * before the leave-confirmation dialog appears.
 */
export function dispatchUnsavedGuardIntercept(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(UNSAVED_GUARD_INTERCEPT_EVENT));
}

export type PendingLeaveAction =
  | { kind: "reset" }
  | { kind: "navigate"; href: string }
  | { kind: "browser-back" };

export interface MultiFileGuardState {
  isProcessing: boolean;
  mode: "merge" | "batch";
  totalFiles: number;
  savedCount: number;
  unsavedCount: number;
  currentIndex: number;
  currentTotal: number;
}

/**
 * Returns true whenever the user has queued multi-file spreadsheets that aren't processed yet
 * or an active merge/batch run in progress.
 */
export function shouldGuardMultiFileWork(
  state: MultiFileGuardState | null
): boolean {
  if (!state || state.totalFiles <= 0) return false;
  return state.isProcessing || state.unsavedCount > 0;
}

/**
 * Checks whether a browser history state object carries SoiSàn's unsaved-session sentinel marker.
 */
export function hasUnsavedHistorySentinel(historyState: unknown): boolean {
  if (!historyState || typeof historyState !== "object") return false;
  return (
    (historyState as Record<string, unknown>)[UNSAVED_HISTORY_GUARD_KEY] === true
  );
}

/**
 * Spreads existing window.history.state keys (preserving Next.js App Router internal fields)
 * while adding our sentinel marker so browser Back events stay interceptable.
 */
export function buildGuardedHistoryState(
  existingState: unknown
): Record<string, unknown> {
  const base =
    existingState && typeof existingState === "object"
      ? { ...(existingState as Record<string, unknown>) }
      : {};
  return {
    ...base,
    [UNSAVED_HISTORY_GUARD_KEY]: true,
  };
}

export interface AnchorClickContext {
  href: string | null;
  target: string | null;
  hasDownloadAttr: boolean;
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  currentOrigin: string;
}

const NON_INTERCEPTED_SCHEMES = ["#", "mailto:", "tel:", "javascript:", "blob:", "data:"];

/**
 * Returns a human-readable Vietnamese label for an internal route href
 * so the unsaved-session confirmation popup clearly names the destination.
 */
export function getRouteDisplayName(href: string): string {
  const trimmed = href.trim();
  if (!trimmed || trimmed === "/") return "trang soi file";

  const [pathPart, queryPart = ""] = trimmed.split("#")[0].split("?");
  const normalizedPath = pathPart.replace(/\/+$/, "") || "/";

  if (normalizedPath === "/") return "trang soi file";
  if (normalizedPath === "/dashboard") return "Lịch sử & Shop";
  if (normalizedPath === "/pricing") return "Gói Pro";
  if (normalizedPath === "/guide") return "Hướng dẫn";
  if (normalizedPath === "/privacy") return "Chính sách bảo mật";
  if (normalizedPath === "/login") return "Đăng nhập";
  if (normalizedPath === "/profile") {
    return queryPart.includes("tab=password") ? "Đổi mật khẩu" : "Thông tin Shop";
  }
  if (normalizedPath === "/admin") {
    return queryPart.includes("tab=reports") ? "Quản trị & Báo cáo" : "Quản trị";
  }
  return "trang khác";
}

/**
 * Decides whether a document-level anchor click represents a standard same-origin
 * SPA navigation that should be intercepted while an unsaved session is open.
 * Returns normalized internal href (pathname + search + hash) or null to ignore.
 */
export function shouldInterceptAnchorClick(ctx: AnchorClickContext): string | null {
  if (ctx.defaultPrevented) return null;
  if (ctx.button !== 0) return null;
  if (ctx.metaKey || ctx.ctrlKey || ctx.shiftKey || ctx.altKey) return null;
  if (ctx.hasDownloadAttr) return null;
  if (ctx.target && ctx.target.trim() !== "" && ctx.target.trim().toLowerCase() !== "_self") {
    return null;
  }

  const rawHref = ctx.href?.trim();
  if (!rawHref) return null;

  const lower = rawHref.toLowerCase();
  if (NON_INTERCEPTED_SCHEMES.some((prefix) => lower.startsWith(prefix))) {
    return null;
  }

  try {
    const parsed = new URL(rawHref, ctx.currentOrigin);
    if (parsed.origin !== ctx.currentOrigin) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
