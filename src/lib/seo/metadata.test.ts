import { describe, expect, it } from "vitest";
import {
  buildNoIndexMetadata,
  buildRootMetadata,
  buildStructuredDataJsonLd,
  HOME_SEO_FAQS,
  SEO_KEYWORDS,
  serializeJsonLdSafe,
  SOCIAL_SAME_AS_URLS,
} from "./metadata";

describe("SEO metadata & JSON-LD", () => {
  it("covers brand aliases (SoiSàn, Soi Sàn, soi san) and core Shopee/TikTok search terms", () => {
    const joined = SEO_KEYWORDS.join(" | ").toLowerCase();
    expect(joined).toContain("soisàn");
    expect(joined).toContain("soi sàn");
    expect(joined).toContain("soi san");
    expect(joined).toContain("soisan");
    expect(joined).toContain("soisan.io.vn");
    expect(joined).toContain("đối soát excel");
    expect(joined).toContain("đối soát shopee");
    expect(joined).toContain("đối soát tiktokshop");
    expect(joined).toContain("đối soát doanh thu shopee");
    expect(joined).toContain("đối soát doanh thu tiktok");
  });

  it("builds valid root metadata with both SoiSàn & Soi Sàn in title/description and 1200x630 OG banner", () => {
    const meta = buildRootMetadata("https://soisan.io.vn/");
    expect(meta.metadataBase?.toString()).toBe("https://soisan.io.vn/");
    expect(meta.alternates?.canonical).toBeUndefined();
    const defaultTitle =
      typeof meta.title === "object" && meta.title && "default" in meta.title
        ? meta.title.default
        : "";
    expect(defaultTitle).toContain("SoiSàn");
    expect(defaultTitle).toContain("Soi Sàn");
    expect(meta.description).toContain("Soi Sàn");
    expect(meta.openGraph?.url).toBe("https://soisan.io.vn");
    expect(meta.openGraph?.siteName).toBe("SoiSàn (Soi Sàn)");
    const ogImages = Array.isArray(meta.openGraph?.images)
      ? meta.openGraph.images
      : [];
    expect(ogImages[0]).toMatchObject({
      url: "/og-banner.jpg",
      width: 1200,
      height: 630,
    });
  });

  it("builds noindex metadata for auth/internal pages so Google never indexes /login", () => {
    const noIdx = buildNoIndexMetadata("Đăng nhập");
    expect(noIdx.title).toBe("Đăng nhập");
    expect(noIdx.robots).toMatchObject({
      index: false,
      follow: false,
    });
  });

  it("builds WebSite, Organization, SoftwareApplication, and FAQPage JSON-LD safely escaped", () => {
    const ld = buildStructuredDataJsonLd("https://soisan.io.vn");
    expect(ld["@graph"]).toHaveLength(4);
    expect(ld["@graph"][0]["@type"]).toBe("WebSite");
    expect(ld["@graph"][0].alternateName).toContain("Soi Sàn");
    expect(ld["@graph"][0].alternateName).toContain("Soi San");
    expect(ld["@graph"][1]["@type"]).toBe("Organization");
    expect(ld["@graph"][1].sameAs).toEqual(SOCIAL_SAME_AS_URLS);
    expect(ld["@graph"][1].sameAs).toContain(
      "https://www.facebook.com/soisan.io.vn"
    );
    expect(ld["@graph"][1].sameAs).toContain(
      "https://www.tiktok.com/@soisan.io.vn"
    );
    expect(ld["@graph"][2]["@type"]).toBe("SoftwareApplication");
    expect(ld["@graph"][3]["@type"]).toBe("FAQPage");
    expect(ld["@graph"][3].mainEntity).toHaveLength(HOME_SEO_FAQS.length);

    const escaped = serializeJsonLdSafe({ test: "</script><img &>" });
    expect(escaped).not.toContain("<");
    expect(escaped).not.toContain(">");
    expect(escaped).not.toContain("&");
  });
});
