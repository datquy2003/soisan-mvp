import { describe, expect, it } from "vitest";
import {
  buildRootMetadata,
  buildStructuredDataJsonLd,
  SEO_KEYWORDS,
  serializeJsonLdSafe,
} from "./metadata";

describe("SEO metadata & JSON-LD", () => {
  it("covers brand aliases and core Shopee/TikTok reconciliation search terms", () => {
    const joined = SEO_KEYWORDS.join(" | ").toLowerCase();
    expect(joined).toContain("soisàn");
    expect(joined).toContain("soi sàn");
    expect(joined).toContain("soisan.io.vn");
    expect(joined).toContain("đối soát excel");
    expect(joined).toContain("đối soát shopee");
    expect(joined).toContain("đối soát tiktokshop");
    expect(joined).toContain("đối soát doanh thu shopee");
    expect(joined).toContain("đối soát doanh thu tiktok");
  });

  it("builds valid root metadata with canonical URL and OpenGraph config", () => {
    const meta = buildRootMetadata("https://soisan.io.vn/");
    expect(meta.metadataBase?.toString()).toBe("https://soisan.io.vn/");
    expect(meta.alternates?.canonical).toBe("/");
    expect(meta.openGraph?.url).toBe("https://soisan.io.vn");
    expect(meta.openGraph?.siteName).toBe("SoiSàn");
  });

  it("builds WebSite, Organization, and SoftwareApplication JSON-LD safely escaped", () => {
    const ld = buildStructuredDataJsonLd("https://soisan.io.vn");
    expect(ld["@graph"]).toHaveLength(3);
    expect(ld["@graph"][0]["@type"]).toBe("WebSite");
    expect(ld["@graph"][0].alternateName).toContain("Soi Sàn");
    expect(ld["@graph"][2]["@type"]).toBe("SoftwareApplication");

    const escaped = serializeJsonLdSafe({ test: "</script><img &>" });
    expect(escaped).not.toContain("<");
    expect(escaped).not.toContain(">");
    expect(escaped).not.toContain("&");
  });
});
