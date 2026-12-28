export const NAV_START_EVENT = "soisan-nav-start";
export const NAV_CANCEL_EVENT = "soisan-nav-cancel";
export const NAV_PENDING_STATE_EVENT = "soisan-nav-pending-state";
export const DATA_LOAD_START_EVENT = "soisan-data-load-start";
export const DATA_LOAD_END_EVENT = "soisan-data-load-end";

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
  /** When true (an outgoing navigation is already in-flight), clicking the current route is still recognized so the user can return/cancel cleanly via queue. */
  allowSameRoute?: boolean;
}

export interface ResolvedNavTarget {
  pathname: string;
  routeKey: string;
}

export interface NavCoordinatorState {
  activeRouteKey: string;
  inFlight: ResolvedNavTarget | null;
  queued: ResolvedNavTarget | null;
}

export type NavClickDecision =
  | {
      action: "noop";
      nextState: NavCoordinatorState;
      shouldPreventDefault: false;
      displayPendingPathname: string | null;
    }
  | {
      action: "navigate_now";
      target: ResolvedNavTarget;
      nextState: NavCoordinatorState;
      shouldPreventDefault: false;
      displayPendingPathname: string;
    }
  | {
      action: "ignore_duplicate";
      nextState: NavCoordinatorState;
      shouldPreventDefault: true;
      displayPendingPathname: string;
    }
  | {
      action: "coalesce_keep_inflight";
      nextState: NavCoordinatorState;
      shouldPreventDefault: true;
      displayPendingPathname: string;
    }
  | {
      action: "queue_after_inflight";
      queuedTarget: ResolvedNavTarget;
      nextState: NavCoordinatorState;
      shouldPreventDefault: true;
      displayPendingPathname: string;
    };

const IGNORED_SCHEMES = ["mailto:", "tel:", "javascript:", "blob:", "data:"];

let currentNavInFlight = false;
let currentNavPendingPathname: string | null = null;
let activeDataLoadCount = 0;

export function setNavCoordinatorSnapshot(snapshot: {
  inFlight: boolean;
  pendingPathname: string | null;
}): void {
  currentNavInFlight = snapshot.inFlight;
  currentNavPendingPathname = snapshot.pendingPathname;
}

export function isNavInFlight(): boolean {
  return currentNavInFlight;
}

export function getCurrentNavPendingPathname(): string | null {
  return currentNavPendingPathname;
}

export function getActiveDataLoadCount(): number {
  return activeDataLoadCount;
}

export function resetActiveDataLoadCount(): void {
  activeDataLoadCount = 0;
}

export function shouldCompleteTopBar(params: {
  routeInFlight: boolean;
  activeDataLoads: number;
}): boolean {
  return !params.routeInFlight && params.activeDataLoads <= 0;
}

export function shouldShowInitialLoadBar(params: {
  navigationType: string | null | undefined;
  referrerPathname: string | null | undefined;
  activeDataLoads: number;
}): boolean {
  if (params.activeDataLoads > 0) return true;
  if (params.navigationType === "reload") return true;
  const ref = params.referrerPathname
    ? normalizePathname(params.referrerPathname)
    : null;
  return ref === "/login" || ref === "/auth/google-callback";
}

export function dispatchDataLoadStart(): void {
  activeDataLoadCount += 1;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DATA_LOAD_START_EVENT));
}

export function dispatchDataLoadEnd(): void {
  activeDataLoadCount = Math.max(0, activeDataLoadCount - 1);
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DATA_LOAD_END_EVENT));
}

/**
 * Pure predicate deciding whether an anchor click triggers a real in-app route change.
 * Rejects modified clicks, new tabs, downloads, disabled links, external origins,
 * same-page hash jumps, and (when idle) clicks targeting the exact current route.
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

  // Same pathname + same query string (including same-page #hash) -> no route load unless an outgoing navigation is already in-flight
  if (
    !input.allowSameRoute &&
    nextNormPath === currentNormPath &&
    nextSearch === currentSearch
  ) {
    return null;
  }

  // Same-page hash jump when idle
  if (
    parsed.hash &&
    nextNormPath === currentNormPath &&
    nextSearch === currentSearch &&
    !input.allowSameRoute
  ) {
    return null;
  }

  return {
    pathname: nextNormPath,
    routeKey: `${nextNormPath}${nextSearch}`,
  };
}

/**
 * Pure state machine serializing rapid navigation clicks so Next.js 15 App Router
 * never receives overlapping concurrent dynamic RSC transitions while one is in-flight.
 * Latest clicked intent always wins cleanly without desyncing URL vs page tree.
 */
export function planRapidNavClick(
  state: NavCoordinatorState,
  target: ResolvedNavTarget
): NavClickDecision {
  if (!state.inFlight) {
    if (target.routeKey === state.activeRouteKey) {
      return {
        action: "noop",
        nextState: state,
        shouldPreventDefault: false,
        displayPendingPathname: null,
      };
    }
    return {
      action: "navigate_now",
      target,
      nextState: {
        activeRouteKey: state.activeRouteKey,
        inFlight: target,
        queued: null,
      },
      shouldPreventDefault: false,
      displayPendingPathname: target.pathname,
    };
  }

  // A navigation is currently in-flight: NEVER fire an overlapping Next.js transition.
  if (target.routeKey === state.inFlight.routeKey) {
    if (state.queued !== null) {
      // User clicked A -> B -> C -> back to B while B is still loading: drop C, finish B!
      return {
        action: "coalesce_keep_inflight",
        nextState: {
          activeRouteKey: state.activeRouteKey,
          inFlight: state.inFlight,
          queued: null,
        },
        shouldPreventDefault: true,
        displayPendingPathname: state.inFlight.pathname,
      };
    }
    return {
      action: "ignore_duplicate",
      nextState: state,
      shouldPreventDefault: true,
      displayPendingPathname: state.inFlight.pathname,
    };
  }

  // User clicked a different route (including returning to origin) while one is in-flight:
  // queue latest intent to run sequentially right after the in-flight transition commits.
  return {
    action: "queue_after_inflight",
    queuedTarget: target,
    nextState: {
      activeRouteKey: state.activeRouteKey,
      inFlight: state.inFlight,
      queued: target,
    },
    shouldPreventDefault: true,
    displayPendingPathname: target.pathname,
  };
}

/**
 * Decides whether a route/search change settles the currently in-flight navigation.
 * Prevents unrelated same-pathname query updates (e.g. replaceState on /profile?tab=...)
 * from prematurely cancelling an outgoing navigation to another pathname.
 */
export function shouldSettleInFlightOnRouteChange(params: {
  prevPathname: string;
  nextPathname: string;
  nextRouteKey: string;
  inFlight: ResolvedNavTarget | null;
}): boolean {
  if (!params.inFlight) return true;
  if (
    normalizePathname(params.nextPathname) !==
    normalizePathname(params.prevPathname)
  ) {
    return true;
  }
  return params.nextRouteKey === params.inFlight.routeKey;
}

/**
 * After an in-flight navigation commits, returns the next queued route to visit (if any).
 */
export function resolvePostCommitQueue(
  committedRouteKey: string,
  queued: ResolvedNavTarget | null
): ResolvedNavTarget | null {
  if (!queued) return null;
  if (queued.routeKey === committedRouteKey) return null;
  return queued;
}

/**
 * Verifies that the mounted page's declared `data-soisan-route` pattern matches
 * `window.location.pathname` (supports both static routes and dynamic `[param]` segments).
 * Used to detect and self-heal any Next.js 15 canonicalUrl-vs-tree desync.
 */
export function doesRenderedRouteMatchPathname(
  renderedRoute: string | null | undefined,
  actualPathname: string
): boolean {
  if (!renderedRoute || !renderedRoute.trim()) return true;
  const normRendered = normalizePathname(renderedRoute.trim());
  const normActual = normalizePathname(actualPathname);
  if (normRendered === normActual) return true;

  const renderedSegs = normRendered.split("/").filter(Boolean);
  const actualSegs = normActual.split("/").filter(Boolean);
  if (renderedSegs.length !== actualSegs.length) return false;

  return renderedSegs.every((seg, idx) => {
    if (seg.startsWith("[") && seg.endsWith("]") && seg.length > 2) {
      return actualSegs[idx].length > 0;
    }
    return seg === actualSegs[idx];
  });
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
