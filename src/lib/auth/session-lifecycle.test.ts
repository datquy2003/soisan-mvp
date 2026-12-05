import { describe, it, expect } from "vitest";
import {
  evaluateTabSessionState,
  hasFreshAuthHandoffCookie,
  hasSupabaseAuthSessionCookie,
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

  it("expires restored tab after long navigate/back_forward gap", () => {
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
});
