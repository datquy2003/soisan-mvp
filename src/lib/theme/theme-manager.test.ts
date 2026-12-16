import { describe, expect, it } from "vitest";
import {
  applyThemeToDocument,
  buildThemeInitScript,
  normalizeThemeMode,
  readStoredTheme,
  THEME_STORAGE_KEY,
} from "./theme-manager";

describe("normalizeThemeMode", () => {
  it("returns 'dark' only for exact 'dark' input and defaults everything else to 'light'", () => {
    expect(normalizeThemeMode("dark")).toBe("dark");
    expect(normalizeThemeMode("light")).toBe("light");
    expect(normalizeThemeMode("system")).toBe("light");
    expect(normalizeThemeMode("")).toBe("light");
    expect(normalizeThemeMode(null)).toBe("light");
    expect(normalizeThemeMode(undefined)).toBe("light");
  });
});

describe("readStoredTheme", () => {
  it("reads persisted 'dark' and 'light' values and handles missing or throwing storage gracefully", () => {
    expect(
      readStoredTheme({
        getItem: (k) => (k === THEME_STORAGE_KEY ? "dark" : null),
      })
    ).toBe("dark");
    expect(
      readStoredTheme({
        getItem: (k) => (k === THEME_STORAGE_KEY ? "light" : null),
      })
    ).toBe("light");
    expect(readStoredTheme({ getItem: () => null })).toBe("light");
    expect(readStoredTheme({ getItem: () => "unexpected" })).toBe("light");
    expect(
      readStoredTheme({
        getItem: () => {
          throw new Error("Blocked storage");
        },
      })
    ).toBe("light");
    expect(readStoredTheme(null)).toBe("light");
  });
});

describe("applyThemeToDocument", () => {
  it("toggles 'dark' class and sets colorScheme accurately", () => {
    const classes = new Set<string>();
    const fakeDoc = {
      documentElement: {
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
        },
        style: { colorScheme: "" },
      },
    } as unknown as Pick<Document, "documentElement">;

    applyThemeToDocument("dark", fakeDoc);
    expect(classes.has("dark")).toBe(true);
    expect(fakeDoc.documentElement.style.colorScheme).toBe("dark");

    applyThemeToDocument("light", fakeDoc);
    expect(classes.has("dark")).toBe(false);
    expect(fakeDoc.documentElement.style.colorScheme).toBe("light");
  });
});

describe("buildThemeInitScript", () => {
  it("embeds the canonical storage key and dark class initialization", () => {
    const script = buildThemeInitScript();
    expect(script).toContain(THEME_STORAGE_KEY);
    expect(script).toContain('classList.add("dark")');
    expect(script).toContain("colorScheme");
  });
});
