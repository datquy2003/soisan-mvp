import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUTH_FLASH_COOKIE,
  AUTH_NOTICE_GATE_COOKIE,
  BANNED_GATE_COOKIE,
  buildAvatarInitScript,
  buildGateCookieOptions,
  compactHttpsAvatarForHeader,
  computeAvatarVersionHash,
  extractAvatarVersionFromHeaderSrc,
  GOOGLE_OIDC_GATE_COOKIE,
  hasDeferredHeaderAvatar,
  HEADER_SNAPSHOT_COOKIE,
  isAuthBannedError,
  isTransientAuthError,
  LINK_EXPIRED_GATE_COOKIE,
  PENDING_RECOVERY_COOKIE,
  PW_RESET_GATE_COOKIE,
  resolveHeaderAvatarSrc,
  signGateToken,
  verifyGateToken,
} from "@/lib/security/auth-gates";
import { evaluateMiddlewareRoutePolicy } from "@/lib/security/route-policy";

const TEST_SECRET = "super_secret_test_hmac_key_for_soisan_2026";

describe("auth-gates HMAC tokens", () => {
  it("signs and verifies payloads within TTL and rejects expired/tampered/cross-scope tokens", async () => {
    const now = 1_766_000_000_000;
    const token = await signGateToken({
      scope: PW_RESET_GATE_COOKIE,
      data: { uid: "user-1", email: "a@example.com", jti: "jti-123" },
      ttlMs: 600_000,
      secret: TEST_SECRET,
      nowMs: now,
    });

    // Valid within TTL
    const ok = await verifyGateToken<{ uid: string; email: string; jti: string }>({
      scope: PW_RESET_GATE_COOKIE,
      token,
      secret: TEST_SECRET,
      nowMs: now + 300_000,
    });
    expect(ok?.uid).toBe("user-1");
    expect(ok?.email).toBe("a@example.com");

    // Cross-scope token MUST be rejected
    const wrongScope = await verifyGateToken({
      scope: LINK_EXPIRED_GATE_COOKIE,
      token,
      secret: TEST_SECRET,
      nowMs: now + 10_000,
    });
    expect(wrongScope).toBeNull();

    // Expired token MUST be rejected
    const expired = await verifyGateToken({
      scope: PW_RESET_GATE_COOKIE,
      token,
      secret: TEST_SECRET,
      nowMs: now + 600_001,
    });
    expect(expired).toBeNull();

    // Future-dated token MUST be rejected
    const futureSkew = await verifyGateToken({
      scope: PW_RESET_GATE_COOKIE,
      token,
      secret: TEST_SECRET,
      nowMs: now - 30_000,
    });
    expect(futureSkew).toBeNull();

    // Tampered payload MUST be rejected
    const [encoded, sig] = token.split(".");
    const tampered = `${encoded.slice(0, -1)}A.${sig}`;
    expect(
      await verifyGateToken({
        scope: PW_RESET_GATE_COOKIE,
        token: tampered,
        secret: TEST_SECRET,
        nowMs: now + 1_000,
      })
    ).toBeNull();

    // Wrong secret MUST be rejected
    expect(
      await verifyGateToken({
        scope: PW_RESET_GATE_COOKIE,
        token,
        secret: "another_totally_different_secret_key_9999",
        nowMs: now + 1_000,
      })
    ).toBeNull();
  });

  it("supports all 8 cookie scopes cleanly", async () => {
    const scopes = [
      HEADER_SNAPSHOT_COOKIE,
      PW_RESET_GATE_COOKIE,
      LINK_EXPIRED_GATE_COOKIE,
      AUTH_NOTICE_GATE_COOKIE,
      PENDING_RECOVERY_COOKIE,
      AUTH_FLASH_COOKIE,
      BANNED_GATE_COOKIE,
      GOOGLE_OIDC_GATE_COOKIE,
    ];
    for (const scope of scopes) {
      const tok = await signGateToken({
        scope,
        data: { marker: scope },
        ttlMs: 60_000,
        secret: TEST_SECRET,
      });
      const verified = await verifyGateToken<{ marker: string }>({
        scope,
        token: tok,
        secret: TEST_SECRET,
      });
      expect(verified?.marker).toBe(scope);
    }
  });

  it("only keeps short HTTPS avatar URLs for header cookie and strips base64 data URLs", () => {
    expect(
      compactHttpsAvatarForHeader("https://lh3.googleusercontent.com/a/abc=s96-c")
    ).toBe("https://lh3.googleusercontent.com/a/abc=s96-c");
    expect(
      compactHttpsAvatarForHeader("data:image/webp;base64,UklGRh4AAABXRUJQ")
    ).toBeNull();
    expect(
      compactHttpsAvatarForHeader(`https://example.com/${"a".repeat(310)}`)
    ).toBeNull();
    expect(compactHttpsAvatarForHeader(null)).toBeNull();

    // Zero-flash header avatar URL resolution:
    // - HTTPS Google/OAuth URLs stay verbatim
    // - Custom uploaded base64 data URLs map to deterministic versioned `/api/profile/avatar?v=<8hex>`
    // - Different users or different images ALWAYS produce distinct cache-busted URLs
    const dataImgA = "data:image/webp;base64,UklGRh4AAABXRUJQ";
    const dataImgB = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=";
    const urlA1 = resolveHeaderAvatarSrc("user-1", dataImgA);
    const urlA2 = resolveHeaderAvatarSrc("user-2", dataImgA);
    const urlB1 = resolveHeaderAvatarSrc("user-1", dataImgB);

    expect(urlA1).toMatch(/^\/api\/profile\/avatar\?v=[0-9a-f]{8}$/);
    expect(urlA1).toBe(
      `/api/profile/avatar?v=${computeAvatarVersionHash("user-1", dataImgA)}`
    );
    expect(urlA1).not.toBe(urlA2); // User isolation
    expect(urlA1).not.toBe(urlB1); // Cache-bust on avatar update
    expect(
      resolveHeaderAvatarSrc(
        "user-1",
        "https://lh3.googleusercontent.com/a/abc=s96-c"
      )
    ).toBe("https://lh3.googleusercontent.com/a/abc=s96-c");
    expect(resolveHeaderAvatarSrc("user-1", null)).toBeNull();
    expect(resolveHeaderAvatarSrc("user-1", "")).toBeNull();
    expect(
      resolveHeaderAvatarSrc("user-1", "data:image/svg+xml;base64,PHN2Zz4=")
    ).toBeNull();

    // Deferred flag is false once a custom avatar resolves to `/api/profile/avatar?v=...`
    expect(hasDeferredHeaderAvatar(dataImgA, "user-1")).toBe(false);
    expect(hasDeferredHeaderAvatar(dataImgA)).toBe(true);
    expect(
      hasDeferredHeaderAvatar(
        "https://lh3.googleusercontent.com/a/abc=s96-c",
        "user-1"
      )
    ).toBe(false);
    expect(hasDeferredHeaderAvatar(null, "user-1")).toBe(false);
    expect(hasDeferredHeaderAvatar("", "user-1")).toBe(false);

    // Pre-paint <head> script strictly binds to the exact 8-hex version and emits nothing for non-versioned/HTTPS avatars
    expect(extractAvatarVersionFromHeaderSrc(urlA1)).toBe(
      computeAvatarVersionHash("user-1", dataImgA)
    );
    expect(
      extractAvatarVersionFromHeaderSrc("https://lh3.googleusercontent.com/a/abc")
    ).toBeNull();
    expect(
      extractAvatarVersionFromHeaderSrc("/api/profile/avatar?v=evil'\"")
    ).toBeNull();

    const initScript = buildAvatarInitScript(urlA1);
    expect(initScript).toContain(computeAvatarVersionHash("user-1", dataImgA));
    expect(initScript).toContain("--soisan-hdr-avt");
    expect(buildAvatarInitScript(null)).toBe("");
    expect(
      buildAvatarInitScript("https://lh3.googleusercontent.com/a/abc")
    ).toBe("");
  });
});

describe("evaluateMiddlewareRoutePolicy — full route guard matrix", () => {
  const noGates = {
    hasPwResetGate: false,
    hasLinkExpiredGate: false,
    hasAuthNoticeGate: false,
    hasPendingRecoveryGate: false,
  };

  it("blocks guests from /admin, /banned, /profile, /shops, /audit, /reset-password, /link-expired, /auth/notice, /auth/switch-confirm", () => {
    for (const p of [
      "/admin",
      "/admin?tab=reports",
      "/banned",
      "/profile",
      "/shops/123",
      "/audit/456",
      "/reset-password",
      "/auth/notice",
      "/auth/switch-confirm",
    ]) {
      expect(
        evaluateMiddlewareRoutePolicy({
          pathname: p,
          authState: "guest",
          ...noGates,
        })
      ).toEqual({ action: "redirect", redirectTo: "/login" });
    }

    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/link-expired",
        authState: "guest",
        ...noGates,
      })
    ).toEqual({ action: "redirect", redirectTo: "/" });

    // Guests with valid single-use gate cookies CAN access /reset-password and /link-expired
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/reset-password",
        authState: "guest",
        ...noGates,
        hasPwResetGate: true,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/link-expired",
        authState: "guest",
        ...noGates,
        hasLinkExpiredGate: true,
      })
    ).toEqual({ action: "allow" });
  });

  it("blocks logged-in regular users from /admin, /banned, /login, /reset-password, and ungated special pages", () => {
    for (const p of [
      "/admin",
      "/banned",
      "/login",
      "/reset-password",
      "/link-expired",
      "/auth/notice",
      "/auth/switch-confirm",
    ]) {
      expect(
        evaluateMiddlewareRoutePolicy({
          pathname: p,
          authState: "active_user",
          ...noGates,
        })
      ).toEqual({ action: "redirect", redirectTo: "/dashboard" });
    }

    // Even WITH a pw reset gate cookie, an active logged-in user is strictly blocked from /reset-password
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/reset-password",
        authState: "active_user",
        ...noGates,
        hasPwResetGate: true,
      })
    ).toEqual({ action: "redirect", redirectTo: "/dashboard" });

    // Item 12A & 12B gated screens are allowed ONLY with valid signed cookies
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/auth/notice",
        authState: "active_user",
        ...noGates,
        hasAuthNoticeGate: true,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/auth/switch-confirm",
        authState: "active_user",
        ...noGates,
        hasPendingRecoveryGate: true,
      })
    ).toEqual({ action: "allow" });
  });

  it("allows active superadmin to /admin but still blocks /banned, /login, /reset-password", () => {
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/admin",
        authState: "active_superadmin",
        ...noGates,
      })
    ).toEqual({ action: "allow" });

    for (const p of ["/banned", "/login", "/reset-password"]) {
      expect(
        evaluateMiddlewareRoutePolicy({
          pathname: p,
          authState: "active_superadmin",
          ...noGates,
        })
      ).toEqual({ action: "redirect", redirectTo: "/dashboard" });
    }
  });

  it("locks banned accounts strictly to /banned across all pages", () => {
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/banned",
        authState: "banned",
        ...noGates,
      })
    ).toEqual({ action: "allow" });

    for (const p of [
      "/",
      "/dashboard",
      "/pricing",
      "/profile",
      "/admin",
      "/login",
      "/reset-password",
    ]) {
      expect(
        evaluateMiddlewareRoutePolicy({
          pathname: p,
          authState: "banned",
          ...noGates,
        })
      ).toEqual({ action: "redirect", redirectTo: "/banned" });
    }
  });

  it("wipes stale auth cookies immediately when a user is deleted and kicks from protected routes", () => {
    for (const p of ["/dashboard", "/profile", "/admin", "/shops/s1", "/audit/a1"]) {
      expect(
        evaluateMiddlewareRoutePolicy({
          pathname: p,
          authState: "deleted_or_invalid",
          ...noGates,
        })
      ).toEqual({
        action: "redirect",
        redirectTo: "/login?reason=account_removed",
        clearAuthCookies: true,
      });
    }

    // Public pages remain accessible as clean Guest while wiping stale auth cookies
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/",
        authState: "deleted_or_invalid",
        ...noGates,
      })
    ).toEqual({ action: "allow", clearAuthCookies: true });
  });

  it("allows /banned for freshly kicked guests carrying server-signed banned gate cookie and detects GoTrue ban vs transient errors", async () => {
    expect(isAuthBannedError({ code: "user_banned", message: "User is banned" })).toBe(true);
    expect(isAuthBannedError({ message: "User is banned until 2126" })).toBe(true);
    expect(isAuthBannedError({ message: "User from sub claim in JWT does not exist" })).toBe(false);

    // Transient network / 5xx errors must NEVER wipe valid cookies
    expect(isTransientAuthError({ name: "AuthRetryableFetchError", message: "fetch failed" })).toBe(true);
    expect(isTransientAuthError({ status: 503, message: "Service Unavailable" })).toBe(true);
    expect(isTransientAuthError({ status: 429, message: "Too Many Requests" })).toBe(true);
    expect(isTransientAuthError({ message: "network timeout" })).toBe(true);
    // Authoritative 401/403 revocations MUST still be treated as non-transient
    expect(isTransientAuthError({ status: 401, code: "session_not_found", message: "Session from session_id claim in JWT does not exist" })).toBe(false);
    expect(isTransientAuthError({ status: 403, code: "user_not_found", message: "User from sub claim in JWT does not exist" })).toBe(false);
    expect(isTransientAuthError(null)).toBe(false);

    // Concurrent 1-hour JWT refresh-token rotation collisions MUST be recognized so SSR/status probes
    // defer to the browser client instead of wiping freshly rotated cookies!
    const { isRefreshTokenRaceError } = await import("./auth-gates");
    expect(
      isRefreshTokenRaceError({
        status: 400,
        code: "refresh_token_not_found",
        message: "Invalid Refresh Token: Refresh Token Not Found",
      })
    ).toBe(true);
    expect(
      isRefreshTokenRaceError({
        status: 400,
        code: "refresh_token_already_used",
        message: "Invalid Refresh Token: Already Used",
      })
    ).toBe(true);
    expect(
      isRefreshTokenRaceError({
        status: 403,
        code: "user_not_found",
        message: "User from sub claim in JWT does not exist",
      })
    ).toBe(false);
    expect(
      isRefreshTokenRaceError({
        status: 403,
        code: "session_not_found",
        message: "Session not found",
      })
    ).toBe(false);

    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/banned",
        authState: "guest",
        ...noGates,
        hasBannedGate: true,
      })
    ).toEqual({ action: "allow" });
  });

  it("hard-protects /auth/google-callback across all 5 auth states", () => {
    // Direct Guest visit without server-signed OIDC gate -> /login
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/auth/google-callback",
        authState: "guest",
        ...noGates,
      })
    ).toEqual({ action: "redirect", redirectTo: "/login" });

    // Legitimate Google OIDC return for Guest carrying valid gate cookie -> allow
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/auth/google-callback",
        authState: "guest",
        ...noGates,
        hasGoogleOidcGate: true,
      })
    ).toEqual({ action: "allow" });

    // Logged-in User & Superadmin are ALWAYS redirected to /dashboard (even with stale gate cookie)
    for (const authState of ["active_user", "active_superadmin"] as const) {
      for (const hasGoogleOidcGate of [false, true]) {
        expect(
          evaluateMiddlewareRoutePolicy({
            pathname: "/auth/google-callback",
            authState,
            ...noGates,
            hasGoogleOidcGate,
          })
        ).toEqual({ action: "redirect", redirectTo: "/dashboard" });
      }
    }

    // Banned accounts are ALWAYS locked to /banned
    for (const hasGoogleOidcGate of [false, true]) {
      expect(
        evaluateMiddlewareRoutePolicy({
          pathname: "/auth/google-callback",
          authState: "banned",
          ...noGates,
          hasGoogleOidcGate,
        })
      ).toEqual({ action: "redirect", redirectTo: "/banned" });
    }

    // Deleted/invalid session cookies are wiped; allowed only when completing fresh Google OIDC login
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/auth/google-callback",
        authState: "deleted_or_invalid",
        ...noGates,
        hasGoogleOidcGate: false,
      })
    ).toEqual({
      action: "redirect",
      redirectTo: "/login",
      clearAuthCookies: true,
    });

    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/auth/google-callback",
        authState: "deleted_or_invalid",
        ...noGates,
        hasGoogleOidcGate: true,
      })
    ).toEqual({ action: "allow", clearAuthCookies: true });
  });

  it("matches /profile strictly by segment boundary and prevents nested static-extension middleware bypass", () => {
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/profile",
        authState: "guest",
        ...noGates,
      })
    ).toEqual({ action: "redirect", redirectTo: "/login" });

    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/profile/settings",
        authState: "guest",
        ...noGates,
      })
    ).toEqual({ action: "redirect", redirectTo: "/login" });

    // Unrelated prefix should fall through to 404 instead of masquerading as /profile
    expect(
      evaluateMiddlewareRoutePolicy({
        pathname: "/profile-nonexistent",
        authState: "guest",
        ...noGates,
      })
    ).toEqual({ action: "allow" });

    // Verify middleware.ts matcher intercepts nested paths ending in image/doc extensions
    const mwSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/middleware.ts"),
      "utf8"
    );
    const matcherMatch = mwSource.match(/matcher:\s*\[\s*"([^"]+)"/);
    expect(matcherMatch).not.toBeNull();
    // Convert Next.js source string escape (\\.) into JS RegExp
    const pattern = matcherMatch![1].replace(/\\\\/g, "\\");
    const re = new RegExp(`^${pattern}$`);

    // Must MATCH middleware (cannot bypass via fake extension on dynamic routes!)
    for (const bypassPath of [
      "/shops/bypass.png",
      "/audit/bypass.svg",
      "/admin/bypass.xml",
      "/profile/bypass.txt",
      "/dashboard",
      "/admin",
    ]) {
      expect(re.test(bypassPath)).toBe(true);
    }

    // Must SKIP middleware for legitimate root static assets & Next internals
    for (const staticPath of [
      "/_next/static/chunks/app.js",
      "/_next/image",
      "/favicon.ico",
      "/soisan-logo.png",
      "/og-banner.jpg",
      "/robots.txt",
      "/sitemap.xml",
    ]) {
      expect(re.test(staticPath)).toBe(false);
    }
  });

  it("sets Expires=Epoch alongside Max-Age=0 on cookie deletions so Next.js appendMutableCookies preserves deletion", () => {
    const delOpts = buildGateCookieOptions({ isSecure: true, maxAgeSeconds: 0 });
    expect(delOpts.maxAge).toBe(0);
    expect(delOpts.expires).toBeInstanceOf(Date);
    expect(delOpts.expires?.getTime()).toBe(0);

    const liveOpts = buildGateCookieOptions({
      isSecure: true,
      maxAgeSeconds: 300,
    });
    expect(liveOpts.maxAge).toBe(300);
    expect("expires" in liveOpts).toBe(false);
  });
});
