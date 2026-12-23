import { describe, expect, it, vi } from "vitest";
import {
  buildLoginHrefForPricingIntent,
  buildPricingReturnPath,
  clearPendingSignupPricingNext,
  parsePricingIntentFromSearch,
  readPendingSignupPricingNext,
  resolveSafePostLoginRedirect,
  savePendingSignupPricingNext,
} from "./pricing-intent";

describe("pricing-intent helpers", () => {
  it("builds login and signup hrefs preserving selected plan and billing cycle", () => {
    expect(buildPricingReturnPath("pro", 3)).toBe("/pricing?plan=pro&months=3");
    expect(buildLoginHrefForPricingIntent("login", "pro", 3)).toBe(
      "/login?mode=login&next=%2Fpricing%3Fplan%3Dpro%26months%3D3"
    );
    expect(buildLoginHrefForPricingIntent("signup", "agency", 12)).toBe(
      "/login?mode=signup&next=%2Fpricing%3Fplan%3Dagency%26months%3D12"
    );
  });

  it("parses valid pricing query params and safely rejects invalid ones", () => {
    expect(parsePricingIntentFromSearch("?plan=pro&months=6")).toEqual({
      plan: "pro",
      months: 6,
    });
    expect(parsePricingIntentFromSearch("?plan=AGENCY&months=12")).toEqual({
      plan: "agency",
      months: 12,
    });
    expect(parsePricingIntentFromSearch("?plan=free&months=99")).toEqual({
      plan: null,
      months: null,
    });
    expect(parsePricingIntentFromSearch("")).toEqual({
      plan: null,
      months: null,
    });
  });

  it("allows safe internal redirects and blocks open redirects & auth loops", () => {
    expect(resolveSafePostLoginRedirect("/pricing?plan=pro&months=3")).toBe(
      "/pricing?plan=pro&months=3"
    );
    expect(resolveSafePostLoginRedirect("/dashboard")).toBe("/dashboard");

    // Open-redirect attempts
    expect(resolveSafePostLoginRedirect("https://evil.example/phish")).toBe(
      "/dashboard"
    );
    expect(resolveSafePostLoginRedirect("//evil.example/phish")).toBe(
      "/dashboard"
    );
    expect(resolveSafePostLoginRedirect("/\\evil.example")).toBe("/dashboard");

    // Auth-loop / gated-page attempts
    expect(resolveSafePostLoginRedirect("/login")).toBe("/dashboard");
    expect(resolveSafePostLoginRedirect("/login?mode=signup")).toBe("/dashboard");
    expect(resolveSafePostLoginRedirect("/auth/notice")).toBe("/dashboard");
    expect(resolveSafePostLoginRedirect("/banned")).toBe("/dashboard");
    expect(resolveSafePostLoginRedirect("/reset-password")).toBe("/dashboard");
    expect(resolveSafePostLoginRedirect("/link-expired")).toBe("/dashboard");
    expect(resolveSafePostLoginRedirect(null)).toBe("/dashboard");
  });

  it("persists and expires pending signup pricing return path safely", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });

    const now = 1_766_000_000_000;
    // Non-pricing paths are ignored
    savePendingSignupPricingNext("/dashboard", now);
    expect(readPendingSignupPricingNext(now + 1000)).toBeNull();

    // Valid pricing path is stored & readable within 30 minutes
    savePendingSignupPricingNext("/pricing?plan=agency&months=6", now);
    expect(readPendingSignupPricingNext(now + 5 * 60_000)).toBe(
      "/pricing?plan=agency&months=6"
    );

    // Expires cleanly after 30 minutes
    expect(readPendingSignupPricingNext(now + 31 * 60_000)).toBeNull();

    // Clear removes it immediately
    savePendingSignupPricingNext("/pricing?plan=pro&months=3", now);
    clearPendingSignupPricingNext();
    expect(readPendingSignupPricingNext(now + 1000)).toBeNull();

    vi.unstubAllGlobals();
  });
});
