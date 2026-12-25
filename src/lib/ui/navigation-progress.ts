export const NAV_START_EVENT = "soisan-nav-start";
export const NAV_CANCEL_EVENT = "soisan-nav-cancel";
export const NAV_PENDING_STATE_EVENT = "soisan-nav-pending-state";

export interface NavStartDetail {
  pathname: string;
  routeKey: string;
}

export interface NavPendingStateDetail {
  pendingPathname: string | null;
}

export interface ResolveNavTargetInput {
  hrefAttr: string | null;
  targetAttr: string | null;
  hasDownloadAttr: boolean;
  ariaDisabled: string | null;
  isModifiedClick: boolean;
  currentOrigin: string;
  currentPathname: string;
  currentSearch: string;
}

export interface ResolvedNavTarget {
  pathname: string;
  routeKey: string;
}

const IGNORED_SCHEMES = ["mailto:", "tel:", "javascript:", "blob:", "data:"];

/**
 * Pure predicate deciding whether an anchor click triggers a real in-app route change.
 * Rejects modified clicks, new tabs, downloads, disabled links, external origins,
 * same-page hash jumps, and clicks targeting the exact current route.
 */
export function resolveInternalNavTarget(
  input: ResolveNavTargetInput
): ResolvedNavTarget | null {
  if (input.isModifiedClick) return null;
  if (input.hasDownloadAttr) return null;
  if (input.ariaDisabled === "true") return null;

  const rawHref = (input.hrefAttr ?? "").trim();
  if (!rawHref || rawHref.startsWith("#")) return null;

  const lowerHref = rawHref.toLowerCase();
  if (IGNORED_SCHEMES.some((scheme) => lowerHref.startsWith(scheme))) {
    return null;
  }

  const target = (input.targetAttr ?? "").trim().toLowerCase();
  if (target && target !== "_self") return null;

  let parsed: URL;
  try {
    parsed = new URL(rawHref, input.currentOrigin);
  } catch {
    return null;
  }

  if (parsed.origin !== input.currentOrigin) return null;

  const currentNormPath = normalizePathname(input.currentPathname);
  const nextNormPath = normalizePathname(parsed.pathname);
  const currentSearch = input.currentSearch ?? "";
  const nextSearch = parsed.search ?? "";

  // Same pathname + same query string (including same-page #hash) -> no route load
  if (nextNormPath === currentNormPath && nextSearch === currentSearch) {
    return null;
  }

  return {
    pathname: nextNormPath,
    routeKey: `${nextNormPath}${nextSearch}`,
  };
}

export function normalizePathname(pathname: string): string {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

/**
 * Smooth asymptotic progress curve (0..93) so the bar gives instant visual life
 * without falsely jumping to 100% before Next.js finishes committing the route.
 */
export function computeNextProgress(current: number): number {
  if (!Number.isFinite(current) || current < 0) return 18;
  if (current >= 93) return 93;
  if (current < 24) return Math.min(34, current + 14);
  if (current < 60) {
    return Number(
      Math.min(60, current + Math.max(4, (65 - current) * 0.28)).toFixed(2)
    );
  }
  if (current < 84) {
    return Number(
      Math.min(84, current + Math.max(2, (88 - current) * 0.2)).toFixed(2)
    );
  }
  return Number(Math.min(93, current + 1.2).toFixed(2));
}

/**
 * Determines whether a top-level header nav item is the currently loading target.
 */
export function isNavItemPending(
  itemHref: string,
  pendingPathname: string | null,
  currentPathname: string
): boolean {
  if (!pendingPathname) return false;
  const normItem = normalizePathname(itemHref);
  const normPending = normalizePathname(pendingPathname);
  const normCurrent = normalizePathname(currentPathname);

  const isAlreadyActive =
    normItem === "/"
      ? normCurrent === "/"
      : normCurrent === normItem || normCurrent.startsWith(`${normItem}/`);
  if (isAlreadyActive) return false;

  if (normItem === "/") return normPending === "/";
  return normPending === normItem || normPending.startsWith(`${normItem}/`);
}

export function dispatchNavStart(href: string): void {
  if (typeof window === "undefined") return;
  const resolved = resolveInternalNavTarget({
    hrefAttr: href,
    targetAttr: null,
    hasDownloadAttr: false,
    ariaDisabled: null,
    isModifiedClick: false,
    currentOrigin: window.location.origin,
    currentPathname: window.location.pathname,
    currentSearch: window.location.search,
  });
  if (!resolved) return;

  window.dispatchEvent(
    new CustomEvent<NavStartDetail>(NAV_START_EVENT, { detail: resolved })
  );
}

export function dispatchNavCancel(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NAV_CANCEL_EVENT));
}
