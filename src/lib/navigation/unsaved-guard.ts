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
