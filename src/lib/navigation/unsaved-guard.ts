import type { Locale } from "@/lib/i18n/types";

export const UNSAVED_HISTORY_GUARD_KEY = "__soisanUnsavedGuard";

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
 * Returns a human-readable localized label for an internal route href
 * so the unsaved-session confirmation popup clearly names the destination.
 */
export function getRouteDisplayName(
  href: string,
  locale: Locale = "vi"
): string {
  const isEn = locale === "en";
  const trimmed = href.trim();
  if (!trimmed || trimmed === "/") return isEn ? "Audit Home" : "trang soi file";

  const [pathPart, queryPart = ""] = trimmed.split("#")[0].split("?");
  const normalizedPath = pathPart.replace(/\/+$/, "") || "/";

  if (normalizedPath === "/") return isEn ? "Audit Home" : "trang soi file";
  if (normalizedPath === "/dashboard") {
    return isEn ? "History & Shops" : "Lịch sử & Shop";
  }
  if (normalizedPath === "/pricing") return isEn ? "Pricing" : "Gói Pro";
  if (normalizedPath === "/guide") return isEn ? "Guide" : "Hướng dẫn";
  if (normalizedPath === "/privacy") {
    return isEn ? "Privacy Policy" : "Chính sách bảo mật";
  }
  if (normalizedPath === "/login") return isEn ? "Sign In" : "Đăng nhập";
  if (normalizedPath === "/profile") {
    return queryPart.includes("tab=password")
      ? isEn
        ? "Change Password"
        : "Đổi mật khẩu"
      : isEn
        ? "Shop Profile"
        : "Thông tin Shop";
  }
  if (normalizedPath === "/admin") {
    return queryPart.includes("tab=reports")
      ? isEn
        ? "Admin & Reports"
        : "Quản trị & Báo cáo"
      : isEn
        ? "Admin"
        : "Quản trị";
  }
  return isEn ? "another page" : "trang khác";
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
