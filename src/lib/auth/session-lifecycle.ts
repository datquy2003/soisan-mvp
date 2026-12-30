// ============================================================================
// Ephemeral Session Lifecycle & Cookie Policy for SoiSàn
// Guarantees:
// 1. All Supabase auth cookies are written as Browser Session Cookies
//    (no 400-day persistent Max-Age / Expires).
// 2. Closing the SoiSàn tab (when no other SoiSàn tab remains open) OR closing
//    Chrome (including Chrome "Continue where you left off" restores) revokes
//    the previous session and requires a fresh login.
// 3. Normal in-app navigation, F5 reload, active multi-tab usage, Google OAuth
//    callbacks, and email verification / password reset links work seamlessly.
// ============================================================================

import {
  type CookieLikeOptions,
  FRESH_AUTH_COOKIE_NAME,
  toSessionCookieOptions,
} from "./session-cookies";

export { FRESH_AUTH_COOKIE_NAME, toSessionCookieOptions };
export type { CookieLikeOptions };

export const TAB_AUTH_STORAGE_KEY = "soisan_tab_auth_v1";
export const TAB_UNLOAD_AT_STORAGE_KEY = "soisan_tab_unload_at_v1";
export const AUTH_BROADCAST_CHANNEL = "soisan_session_lifecycle_v1";

// Thresholds for distinguishing a fast F5 / in-app navigation from a closed-tab/browser restore
export const MAX_RELOAD_UNLOAD_GAP_MS = 30_000;
export const MAX_NAVIGATE_UNLOAD_GAP_MS = 15_000;
export const OTHER_TAB_PROBE_TIMEOUT_MS = 140;

export type NavigationKind =
  | "navigate"
  | "reload"
  | "back_forward"
  | "prerender"
  | "unknown";

export type TabSessionDecision =
  | "guest"
  | "allow"
  | "allow_fresh"
  | "expired_restore"
  | "probe_other_tabs";

export type TabSessionResolution = "guest" | "active" | "expired";

/**
 * Checks whether a raw Cookie header / document.cookie string holds an active
 * Supabase auth-token cookie (explicitly ignoring PKCE `-code-verifier` cookies).
 */
export function hasSupabaseAuthSessionCookie(cookieStr: string): boolean {
  if (!cookieStr) return false;
  const parts = cookieStr.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const rawName = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) continue;
    // Matches sb-<project>-auth-token or chunked sb-<project>-auth-token.0, .1, ...
    // Does NOT match sb-<project>-auth-token-code-verifier
    if (/^sb-[a-z0-9_-]+-auth-token(?:\.\d+)?$/i.test(rawName)) {
      return true;
    }
  }
  return false;
}

export function hasFreshAuthHandoffCookie(cookieStr: string): boolean {
  if (!cookieStr) return false;
  const parts = cookieStr.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const rawName = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (rawName === FRESH_AUTH_COOKIE_NAME && rawVal === "1") {
      return true;
    }
  }
  return false;
}

export function isProtectedRoutePath(pathname: string): boolean {
  return (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/shops") ||
    pathname.startsWith("/audit")
  );
}

/**
 * Detects mobile/tablet browsers (iOS Safari, iPadOS, Android Chrome) where switching
 * to another app for a few minutes triggers OS background suspension (`pagehide` / JetSam
 * tab reload) even though the user NEVER closed the tab or browser.
 */
export function isMobileBrowserUserAgent(userAgent: string): boolean {
  if (!userAgent) return false;
  return /iphone|ipad|ipod|android|mobile|crios|fxios/i.test(userAgent);
}

/**
 * Pure decision function for evaluating whether the current browser tab
 * owns an active ephemeral session or inherited a stale cookie after exit.
 */
export function evaluateTabSessionState(params: {
  hasSupabaseAuthCookie: boolean;
  hasFreshAuthCookie: boolean;
  hasTabAuthMarker: boolean;
  lastUnloadAt: number | null;
  navigationType: NavigationKind;
  now: number;
  isMobileBrowser?: boolean;
  wasDiscarded?: boolean;
}): TabSessionDecision {
  const {
    hasSupabaseAuthCookie,
    hasFreshAuthCookie,
    hasTabAuthMarker,
    lastUnloadAt,
    navigationType,
    now,
    isMobileBrowser = false,
    wasDiscarded = false,
  } = params;

  if (!hasSupabaseAuthCookie) {
    return "guest";
  }

  if (hasFreshAuthCookie) {
    return "allow_fresh";
  }

  if (hasTabAuthMarker) {
    // 1) On mobile browsers (e.g. iPhone Safari), switching apps triggers background suspension
    //    & OS tab reload while keeping sessionStorage alive for that open tab.
    // 2) On Desktop PC browsers (Chrome 110+, Edge, Brave, Cốc Cốc), built-in "Memory Saver /
    //    Tab Sleeping" discards inactive background tabs to free RAM (`document.wasDiscarded === true`)
    //    even though the user NEVER closed the tab or browser!
    if (
      !isMobileBrowser &&
      !wasDiscarded &&
      lastUnloadAt !== null &&
      Number.isFinite(lastUnloadAt)
    ) {
      const gapMs = Math.max(0, now - lastUnloadAt);
      const maxAllowedGap =
        navigationType === "reload"
          ? MAX_RELOAD_UNLOAD_GAP_MS
          : MAX_NAVIGATE_UNLOAD_GAP_MS;
      if (gapMs > maxAllowedGap) {
        return "expired_restore";
      }
    }
    return "allow";
  }

  // Browser has an auth cookie, but this tab has no sessionStorage marker and no fresh callback cookie.
  // Probe whether another live SoiSàn tab is currently open right now.
  return "probe_other_tabs";
}

// ============================================================================
// Client Runtime Helpers (Browser Only)
// ============================================================================

let tabVerified = false;
let sessionGatePromise: Promise<TabSessionResolution> | null = null;
let lastResolvedState: TabSessionResolution | null = null;

function readNavigationKind(): NavigationKind {
  if (typeof window === "undefined" || !("performance" in window)) {
    return "unknown";
  }
  try {
    const entries = window.performance.getEntriesByType("navigation");
    const first = entries[0] as PerformanceNavigationTiming | undefined;
    if (
      first?.type === "navigate" ||
      first?.type === "reload" ||
      first?.type === "back_forward" ||
      first?.type === "prerender"
    ) {
      return first.type;
    }
  } catch {
    // Ignore unsupported environments
  }
  return "unknown";
}

export function consumeFreshAuthHandoffCookie(): void {
  if (typeof document === "undefined") return;
  const securePart =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${FRESH_AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${securePart}`;
}

export function markCurrentTabAuthenticated(): void {
  tabVerified = true;
  lastResolvedState = "active";
  sessionGatePromise = Promise.resolve("active");
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(TAB_AUTH_STORAGE_KEY, "1");
    window.sessionStorage.removeItem(TAB_UNLOAD_AT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function clearTabSessionMarkers(): void {
  tabVerified = false;
  lastResolvedState = null;
  sessionGatePromise = null;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_AUTH_STORAGE_KEY);
    window.sessionStorage.removeItem(TAB_UNLOAD_AT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function recordTabPageHide(): void {
  if (typeof window === "undefined") return;
  try {
    if (window.sessionStorage.getItem(TAB_AUTH_STORAGE_KEY) === "1") {
      window.sessionStorage.setItem(
        TAB_UNLOAD_AT_STORAGE_KEY,
        String(Date.now())
      );
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearTabUnloadMarker(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_UNLOAD_AT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function isCurrentTabSessionVerified(): boolean {
  return tabVerified;
}

export function peekTabSessionResolution(): TabSessionResolution | null {
  return lastResolvedState;
}

// Unique per-tab runtime ID so BroadcastChannel events never echo back into the originating tab
const TAB_INSTANCE_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

export function broadcastForceSignOut(): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.postMessage({ type: "FORCE_SIGNOUT", senderTabId: TAB_INSTANCE_ID });
    ch.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function broadcastAuthSignedIn(redirectTo?: string): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.postMessage({
      type: "AUTH_SIGNED_IN",
      senderTabId: TAB_INSTANCE_ID,
      redirectTo,
    });
    ch.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

function probeForAnotherLiveTab(): Promise<boolean> {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const nonce = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let ch: BroadcastChannel | null = null;

    const finish = (alive: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        ch?.close();
      } catch {
        // Ignore close error
      }
      resolve(alive);
    };

    const timer = window.setTimeout(() => finish(false), OTHER_TAB_PROBE_TIMEOUT_MS);

    try {
      ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      ch.onmessage = (event: MessageEvent) => {
        const msg = event.data as { type?: string; nonce?: string } | undefined;
        if (msg?.type === "PONG_ACTIVE_TAB" && msg.nonce === nonce) {
          finish(true);
        }
      };
      ch.postMessage({ type: "PING_ACTIVE_TAB", nonce });
    } catch {
      finish(false);
    }
  });
}

/**
 * Ensures the current browser tab holds a valid ephemeral session.
 * - Returns "guest" immediately (0ms) if no Supabase auth cookie exists.
 * - Returns "active" immediately (0ms) for an already-verified tab or fresh auth callback.
 * - Probes open tabs (~140ms max) when opening a new tab with an existing cookie.
 * - Returns "expired" if the user closed the website / browser and returned later.
 */
export function ensureActiveTabSession(): Promise<TabSessionResolution> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve("guest");
  }

  if (sessionGatePromise) {
    return sessionGatePromise;
  }

  sessionGatePromise = (async (): Promise<TabSessionResolution> => {
    const cookieStr = document.cookie ?? "";
    const hasAuthCookie = hasSupabaseAuthSessionCookie(cookieStr);
    const hasFreshCookie = hasFreshAuthHandoffCookie(cookieStr);

    let hasTabMarker = false;
    let lastUnloadAt: number | null = null;
    try {
      hasTabMarker = window.sessionStorage.getItem(TAB_AUTH_STORAGE_KEY) === "1";
      const rawUnload = window.sessionStorage.getItem(TAB_UNLOAD_AT_STORAGE_KEY);
      if (rawUnload) {
        const parsed = Number(rawUnload);
        if (Number.isFinite(parsed)) lastUnloadAt = parsed;
      }
    } catch {
      // Ignore storage errors
    }

    const isMobileBrowser =
      typeof navigator !== "undefined" &&
      isMobileBrowserUserAgent(navigator.userAgent ?? "");
    const wasDiscarded = Boolean(
      (document as Document & { wasDiscarded?: boolean }).wasDiscarded
    );

    const decision = evaluateTabSessionState({
      hasSupabaseAuthCookie: hasAuthCookie,
      hasFreshAuthCookie: hasFreshCookie,
      hasTabAuthMarker: hasTabMarker,
      lastUnloadAt,
      navigationType: readNavigationKind(),
      now: Date.now(),
      isMobileBrowser,
      wasDiscarded,
    });

    if (decision === "guest") {
      clearTabSessionMarkers();
      lastResolvedState = "guest";
      sessionGatePromise = Promise.resolve("guest");
      return "guest";
    }

    if (decision === "allow_fresh") {
      consumeFreshAuthHandoffCookie();
      markCurrentTabAuthenticated();
      return "active";
    }

    if (decision === "allow") {
      markCurrentTabAuthenticated();
      return "active";
    }

    // Both `probe_other_tabs` AND `expired_restore` probe live sibling tabs first:
    // if ANY other SoiSàn tab is currently open on this browser, the browser was NOT
    // closed — keep the session active instead of broadcasting FORCE_SIGNOUT to open tabs!
    const anotherTabIsOpen = await probeForAnotherLiveTab();
    if (anotherTabIsOpen) {
      markCurrentTabAuthenticated();
      return "active";
    }

    clearTabSessionMarkers();
    lastResolvedState = "expired";
    sessionGatePromise = Promise.resolve("expired");
    return "expired";
  })();

  return sessionGatePromise;
}

/**
 * Attaches tab lifecycle listeners (pagehide + BroadcastChannel responder + cross-tab signout).
 * Returns a cleanup function.
 */
export function attachTabLifecycleListeners(
  onRemoteForceSignOut: () => void,
  onRemoteSignedIn?: (redirectTo?: string) => void
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const handlePageHide = (event: PageTransitionEvent) => {
    // On iOS Safari / mobile browsers, switching apps puts the tab into BFCache (`persisted: true`).
    // Never mark a suspended background tab as unloaded/closed!
    if (event.persisted) {
      clearTabUnloadMarker();
      return;
    }
    recordTabPageHide();
  };

  const handlePageShow = () => {
    if (tabVerified) {
      clearTabUnloadMarker();
    }
  };

  const handleVisibilityChange = () => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "visible" &&
      tabVerified
    ) {
      clearTabUnloadMarker();
    }
  };

  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("pageshow", handlePageShow);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      ch.onmessage = (event: MessageEvent) => {
        const msg = event.data as
          | {
              type?: string;
              nonce?: string;
              senderTabId?: string;
              redirectTo?: string;
            }
          | undefined;
        // Ignore messages originated by THIS same browser tab (prevents self-hijacking redirects!)
        if (msg?.senderTabId && msg.senderTabId === TAB_INSTANCE_ID) {
          return;
        }
        if (
          msg?.type === "PING_ACTIVE_TAB" &&
          msg.nonce &&
          tabVerified &&
          hasSupabaseAuthSessionCookie(document.cookie ?? "")
        ) {
          ch?.postMessage({ type: "PONG_ACTIVE_TAB", nonce: msg.nonce });
        } else if (msg?.type === "FORCE_SIGNOUT") {
          clearTabSessionMarkers();
          onRemoteForceSignOut();
        } else if (msg?.type === "AUTH_SIGNED_IN") {
          onRemoteSignedIn?.(msg.redirectTo);
        }
      };
    } catch {
      ch = null;
    }
  }

  return () => {
    window.removeEventListener("pagehide", handlePageHide);
    window.removeEventListener("pageshow", handlePageShow);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    try {
      ch?.close();
    } catch {
      // Ignore close error
    }
  };
}
