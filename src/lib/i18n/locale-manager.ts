import { DEFAULT_LOCALE, type Locale } from "./types";

export const LOCALE_COOKIE_NAME = "soisan_locale_v1";
export const LOCALE_STORAGE_KEY = "soisan_locale_v1";
export const LOCALE_CHANGE_EVENT = "soisan:locale-change";
const LOCALE_COOKIE_MAX_AGE_SECONDS = 31_536_000; // 1 year

/**
 * Normalizes any raw locale string into a supported Locale ("vi" | "en").
 * Defaults strictly to "vi" so Vietnamese SEO & default UX are always preserved.
 */
export function normalizeLocale(value: unknown): Locale {
  if (typeof value !== "string") return DEFAULT_LOCALE;
  const cleaned = value.trim().toLowerCase();
  if (cleaned === "en" || cleaned.startsWith("en-") || cleaned.startsWith("en_")) {
    return "en";
  }
  return DEFAULT_LOCALE;
}

/**
 * Parses `soisan_locale_v1` from a raw Cookie header string.
 */
export function parseLocaleFromCookie(
  cookieHeader: string | null | undefined
): Locale {
  if (!cookieHeader) return DEFAULT_LOCALE;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === LOCALE_COOKIE_NAME) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return normalizeLocale(decodeURIComponent(rawVal));
      } catch {
        return normalizeLocale(rawVal);
      }
    }
  }
  return DEFAULT_LOCALE;
}

interface RequestLike {
  headers?: Pick<Headers, "get"> | null;
  cookies?: {
    get(name: string): { value: string } | undefined;
  } | null;
}

/**
 * Extracts the user's preferred Locale on the server from a NextRequest / Request.
 * Defaults to "vi" when no `soisan_locale_v1` cookie is set.
 */
export function getRequestLocale(request?: RequestLike | null): Locale {
  if (!request) return DEFAULT_LOCALE;
  const cookieObj = request.cookies?.get?.(LOCALE_COOKIE_NAME);
  if (cookieObj && typeof cookieObj.value === "string") {
    return normalizeLocale(cookieObj.value);
  }
  const cookieHeader = request.headers?.get?.("cookie");
  return parseLocaleFromCookie(cookieHeader);
}

/**
 * Reads persisted locale in the browser (Cookie takes priority to stay 100% aligned with SSR,
 * falling back to localStorage).
 */
export function readClientLocale(): Locale {
  if (typeof document !== "undefined") {
    const fromCookie = parseLocaleFromCookie(document.cookie);
    if (document.cookie.includes(`${LOCALE_COOKIE_NAME}=`)) {
      return fromCookie;
    }
  }
  if (typeof window !== "undefined") {
    try {
      return normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
    } catch {
      return DEFAULT_LOCALE;
    }
  }
  return DEFAULT_LOCALE;
}

/**
 * Persists, applies to `<html lang>`, and broadcasts a locale change across
 * all mounted client components with 0ms latency (no reload required).
 */
export function setAppLocale(locale: Locale): Locale {
  const normalized = normalizeLocale(locale);
  if (typeof document !== "undefined") {
    document.documentElement.lang = normalized;
    const secureFlag =
      typeof window !== "undefined" && window.location.protocol === "https:"
        ? "; Secure"
        : "";
    document.cookie = `${LOCALE_COOKIE_NAME}=${normalized}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // Ignore private-mode / quota storage errors
    }
    window.dispatchEvent(
      new CustomEvent<Locale>(LOCALE_CHANGE_EVENT, { detail: normalized })
    );
  }
  return normalized;
}
