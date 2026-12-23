import { describe, expect, it } from "vitest";
import {
  buildLoginHrefForPricingIntent,
  buildPricingReturnPath,
  parsePricingIntentFromSearch,
  resolveSafePostLoginRedirect,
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
});
