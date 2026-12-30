import { describe, it, expect, vi } from "vitest";
import { isPureAuthTokenClearBatch } from "./session-cookies";
import {
  attachTabLifecycleListeners,
  broadcastAuthSignedIn,
  evaluateTabSessionState,
  hasFreshAuthHandoffCookie,
  hasSupabaseAuthSessionCookie,
  isMobileBrowserUserAgent,
  isProtectedRoutePath,
  MAX_NAVIGATE_UNLOAD_GAP_MS,
  MAX_RELOAD_UNLOAD_GAP_MS,
  toSessionCookieOptions,
} from "./session-lifecycle";

describe("toSessionCookieOptions", () => {
  it("strips 400-day maxAge and expires on normal session writes", () => {
    const res = toSessionCookieOptions("base64-eyJhbGciOi...", {
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      maxAge: 400 * 24 * 60 * 60,
      expires: new Date(Date.now() + 86_400_000),
    });
    expect(res.path).toBe("/");
    expect(res.sameSite).toBe("lax");
    expect(res.maxAge).toBeUndefined();
    expect(res.expires).toBeUndefined();
  });

  it("preserves maxAge: 0 and empty-value cookie deletions", () => {
    const byZero = toSessionCookieOptions("abc", { path: "/", maxAge: 0 });
    expect(byZero.maxAge).toBe(0);

    const byEmpty = toSessionCookieOptions("", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
    expect(byEmpty.maxAge).toBe(0);
    expect(byEmpty.expires).toBeInstanceOf(Date);
  });

  it("blocks pure sb-*-auth-token wipe batches from lost concurrent refresh races while allowing TOKEN_REFRESHED chunk-shrinking and PKCE cleanup", () => {
    // Lost refresh-token race inside @supabase/ssr emits SIGNED_OUT with ONLY empty auth-token deletions
    expect(
      isPureAuthTokenClearBatch([
        {
          name: "sb-dmalyagjtsufpkdhiitl-auth-token.0",
          value: "",
          options: { maxAge: 0 },
        },
        {
          name: "sb-dmalyagjtsufpkdhiitl-auth-token.1",
          value: "",
          options: { maxAge: 0 },
        },
      ])
    ).toBe(true);

    // Valid TOKEN_REFRESHED shrinking from 2 chunks (.0 + .1) to 1 chunk (.0) MUST be allowed
    expect(
      isPureAuthTokenClearBatch([
        {
          name: "sb-dmalyagjtsufpkdhiitl-auth-token.1",
          value: "",
          options: { maxAge: 0 },
        },
        {
          name: "sb-dmalyagjtsufpkdhiitl-auth-token.0",
          value: "base64-eyJhbGciOi...",
          options: { maxAge: 34560000 },
        },
      ])
    ).toBe(false);

    // PKCE code verifier removal MUST be allowed
    expect(
      isPureAuthTokenClearBatch([
        {
          name: "sb-dmalyagjtsufpkdhiitl-auth-token-code-verifier",
          value: "",
          options: { maxAge: 0 },
        },
      ])
    ).toBe(false);
  });
});

describe("cookie detectors", () => {
  it("detects single and chunked Supabase auth tokens while ignoring PKCE verifier", () => {
    expect(hasSupabaseAuthSessionCookie("")).toBe(false);
    expect(
      hasSupabaseAuthSessionCookie(
        "sb-dmalyagjtsufpkdhiitl-auth-token-code-verifier=abc123"
      )
    ).toBe(false);
    expect(
      hasSupabaseAuthSessionCookie(
        "sb-dmalyagjtsufpkdhiitl-auth-token=base64-xyz"
      )
    ).toBe(true);
    expect(
      hasSupabaseAuthSessionCookie(
        "foo=1; sb-dmalyagjtsufpkdhiitl-auth-token.0=chunk0; sb-dmalyagjtsufpkdhiitl-auth-token.1=chunk1"
      )
    ).toBe(true);
    expect(
      hasSupabaseAuthSessionCookie("sb-dmalyagjtsufpkdhiitl-auth-token=")
    ).toBe(false);
  });

  it("detects one-time fresh auth handoff cookie", () => {
    expect(hasFreshAuthHandoffCookie("soisan_fresh_auth=1")).toBe(true);
    expect(hasFreshAuthHandoffCookie("foo=bar; soisan_fresh_auth=1")).toBe(true);
    expect(hasFreshAuthHandoffCookie("soisan_fresh_auth=")).toBe(false);
    expect(hasFreshAuthHandoffCookie("foo=bar")).toBe(false);
  });
});

describe("evaluateTabSessionState", () => {
  const now = 1_750_000_000_000;

  it("returns guest immediately when no Supabase auth cookie exists", () => {
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: false,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: false,
        lastUnloadAt: null,
        navigationType: "navigate",
        now,
      })
    ).toBe("guest");
  });

  it("allows fresh OAuth / email-verification callback tab even with empty sessionStorage", () => {
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: true,
        hasTabAuthMarker: false,
        lastUnloadAt: null,
        navigationType: "navigate",
        now,
      })
    ).toBe("allow_fresh");
  });

  it("allows fast F5 reload in an already-authenticated tab", () => {
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: true,
        lastUnloadAt: now - 1_200,
        navigationType: "reload",
        now,
      })
    ).toBe("allow");
  });

  it("expires Chrome 'Continue where you left off' restored tab after long reload gap", () => {
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: true,
        lastUnloadAt: now - (MAX_RELOAD_UNLOAD_GAP_MS + 1_000),
        navigationType: "reload",
        now,
      })
    ).toBe("expired_restore");
  });

  it("expires restored tab after long navigate/back_forward gap on desktop, but keeps open mobile Safari tab alive after app-switch reload", () => {
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: true,
        lastUnloadAt: now - (MAX_NAVIGATE_UNLOAD_GAP_MS + 1_000),
        navigationType: "back_forward",
        now,
      })
    ).toBe("expired_restore");

    // Mobile Safari (iPhone) switching apps for 5 minutes: OS reloads tab while preserving sessionStorage
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: true,
        lastUnloadAt: now - 5 * 60_000,
        navigationType: "reload",
        now,
        isMobileBrowser: true,
      })
    ).toBe("allow");

    // Desktop PC Chrome / Edge "Memory Saver" discarding a background tab for 30 minutes (`wasDiscarded: true`)
    // MUST keep the user's PC session alive when clicking back into the tab!
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: true,
        lastUnloadAt: now - 30 * 60_000,
        navigationType: "reload",
        now,
        isMobileBrowser: false,
        wasDiscarded: true,
      })
    ).toBe("allow");

    // Closing the mobile Safari tab clears sessionStorage (`hasTabAuthMarker: false`) -> still probes & expires!
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: false,
        lastUnloadAt: null,
        navigationType: "navigate",
        now,
        isMobileBrowser: true,
      })
    ).toBe("probe_other_tabs");

    expect(
      isMobileBrowserUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
      )
    ).toBe(true);
    expect(
      isMobileBrowserUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      )
    ).toBe(false);
  });

  it("probes other open tabs when a brand new tab inherits a browser auth cookie", () => {
    expect(
      evaluateTabSessionState({
        hasSupabaseAuthCookie: true,
        hasFreshAuthCookie: false,
        hasTabAuthMarker: false,
        lastUnloadAt: null,
        navigationType: "navigate",
        now,
      })
    ).toBe("probe_other_tabs");
  });

  it("identifies protected account routes accurately", () => {
    expect(isProtectedRoutePath("/dashboard")).toBe(true);
    expect(isProtectedRoutePath("/admin")).toBe(true);
    expect(isProtectedRoutePath("/profile")).toBe(true);
    expect(isProtectedRoutePath("/shops/abc")).toBe(true);
    expect(isProtectedRoutePath("/audit/xyz")).toBe(true);
    expect(isProtectedRoutePath("/")).toBe(false);
    expect(isProtectedRoutePath("/pricing")).toBe(false);
    expect(isProtectedRoutePath("/guide")).toBe(false);
    expect(isProtectedRoutePath("/login")).toBe(false);
    expect(isProtectedRoutePath("/privacy")).toBe(false);
  });

  it("ignores same-tab AUTH_SIGNED_IN broadcast echo while notifying remote tabs with redirectTo", () => {
    const channels: Array<{
      onmessage: ((ev: MessageEvent) => void) | null;
      postMessage: (data: unknown) => void;
      close: () => void;
    }> = [];

    class MockBroadcastChannel {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor() {
        channels.push(this);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.onmessage) {
            ch.onmessage({ data } as MessageEvent);
          }
        }
      }
      close() {
        const idx = channels.indexOf(this);
        if (idx >= 0) channels.splice(idx, 1);
      }
    }

    vi.stubGlobal("window", {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    const onSignOut = vi.fn();
    const onSignedIn = vi.fn();
    const detach = attachTabLifecycleListeners(onSignOut, onSignedIn);

    // Same-tab broadcast MUST be ignored so originating tab keeps its /pricing redirect!
    broadcastAuthSignedIn("/pricing?plan=pro&months=3");
    expect(onSignedIn).not.toHaveBeenCalled();

    // Message from a DIFFERENT tab MUST trigger onSignedIn with redirectTo
    const remoteCh = new MockBroadcastChannel();
    remoteCh.postMessage({
      type: "AUTH_SIGNED_IN",
      senderTabId: "different-remote-tab-id",
      redirectTo: "/pricing?plan=pro&months=3",
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(onSignedIn).toHaveBeenCalledWith("/pricing?plan=pro&months=3");

    remoteCh.close();
    detach();
    vi.unstubAllGlobals();
  });
});
