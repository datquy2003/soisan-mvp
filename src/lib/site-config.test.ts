import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SITE_URL,
  getSiteUrl,
  SUPPORT_EMAIL,
  SUPPORT_MAILTO,
} from "./site-config";

describe("site-config", () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  afterEach(() => {
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }
  });

  it("exposes official support email and mailto URI", () => {
    expect(SUPPORT_EMAIL).toBe("support@soisan.io.vn");
    expect(SUPPORT_MAILTO).toBe("mailto:support@soisan.io.vn");
    expect(DEFAULT_SITE_URL).toBe("https://soisan.io.vn");
  });

  it("normalizes NEXT_PUBLIC_SITE_URL and falls back to soisan.io.vn", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(getSiteUrl()).toBe("https://soisan.io.vn");

    process.env.NEXT_PUBLIC_SITE_URL = "  https://soisan.io.vn///  ";
    expect(getSiteUrl()).toBe("https://soisan.io.vn");
  });
});
