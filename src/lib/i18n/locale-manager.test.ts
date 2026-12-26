import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  formatDate,
  formatDecimal,
  formatIsoDateLocalized,
  formatNumber,
  formatPercent,
  getDictionary,
  getRequestLocale,
  normalizeLocale,
  parseLocaleFromCookie,
} from "@/lib/i18n";
import { viDictionary } from "@/lib/i18n/dictionaries/vi";
import { enDictionary } from "@/lib/i18n/dictionaries/en";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("i18n locale-manager & dictionaries", () => {
  it("normalizes locales safely with strict Vietnamese default", () => {
    expect(DEFAULT_LOCALE).toBe("vi");
    expect(normalizeLocale("en")).toBe("en");
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("EN_GB")).toBe("en");
    expect(normalizeLocale("vi")).toBe("vi");
    expect(normalizeLocale("vi-VN")).toBe("vi");
    expect(normalizeLocale("fr")).toBe("vi");
    expect(normalizeLocale("")).toBe("vi");
    expect(normalizeLocale(null)).toBe("vi");
    expect(normalizeLocale(undefined)).toBe("vi");
  });

  it("parses locale cookie accurately from raw Cookie header & Request objects", () => {
    expect(parseLocaleFromCookie(null)).toBe("vi");
    expect(parseLocaleFromCookie("")).toBe("vi");
    expect(parseLocaleFromCookie(`foo=1; ${LOCALE_COOKIE_NAME}=en; bar=2`)).toBe(
      "en"
    );
    expect(parseLocaleFromCookie(`${LOCALE_COOKIE_NAME}=vi`)).toBe("vi");
    expect(parseLocaleFromCookie(`${LOCALE_COOKIE_NAME}=invalid`)).toBe("vi");

    const enReq = new Request("https://soisan.io.vn/api/profile", {
      headers: { cookie: `sb-token=abc; ${LOCALE_COOKIE_NAME}=en` },
    });
    expect(getRequestLocale(enReq)).toBe("en");

    const defaultReq = new Request("https://soisan.io.vn/api/profile");
    expect(getRequestLocale(defaultReq)).toBe("vi");

    expect(
      getRequestLocale({
        cookies: {
          get: (name) =>
            name === LOCALE_COOKIE_NAME ? { value: "en" } : undefined,
        },
      })
    ).toBe("en");
  });

  it("guarantees 100% key symmetry and non-empty translations across vi and en dictionaries", () => {
    const viKeys = collectLeafKeys(
      viDictionary as unknown as Record<string, unknown>
    );
    const enKeys = collectLeafKeys(
      enDictionary as unknown as Record<string, unknown>
    );

    expect(viKeys.length).toBeGreaterThan(150);
    expect(enKeys).toEqual(viKeys);
    expect(getDictionary("vi")).toBe(viDictionary);
    expect(getDictionary("en")).toBe(enDictionary);

    // Ensure no placeholder/empty translations (except intentional empty prefix in en.upload.heroDescLead)
    for (const key of enKeys) {
      if (key === "upload.heroDescLead") continue;
      const parts = key.split(".");
      let cur: unknown = enDictionary;
      for (const p of parts) {
        cur = (cur as Record<string, unknown>)[p];
      }
      expect(typeof cur, `Missing string at en.${key}`).toBe("string");
      expect((cur as string).trim().length, `Empty string at en.${key}`).toBeGreaterThan(0);
    }
  });

  it("formats numbers, percentages, and ISO dates cleanly per locale", () => {
    expect(formatNumber(12500, "vi")).toBe("12.500");
    expect(formatNumber(12500, "en")).toBe("12,500");

    expect(formatDecimal(14.89, 2, "vi")).toBe("14,89");
    expect(formatDecimal(14.89, 2, "en")).toBe("14.89");

    expect(formatPercent(0.1489, 2, "vi")).toBe("14,89%");
    expect(formatPercent(0.1489, 2, "en")).toBe("14.89%");

    expect(formatIsoDateLocalized("2026-11-22", "vi")).toBe("22/11/2026");
    expect(formatIsoDateLocalized("2026-11-22", "en")).toBe("Nov 22, 2026");
    expect(formatDate("invalid", "en")).toBe("—");
  });
});
