import { enDictionary } from "./dictionaries/en";
import { viDictionary } from "./dictionaries/vi";
import type { Dictionary, Locale } from "./types";

export { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./types";
export type { Dictionary, Locale } from "./types";
export {
  LOCALE_CHANGE_EVENT,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  getRequestLocale,
  normalizeLocale,
  parseLocaleFromCookie,
  readClientLocale,
  setAppLocale,
} from "./locale-manager";
export {
  formatDate,
  formatDateTime,
  formatDecimal,
  formatIsoDateLocalized,
  formatNumber,
  formatPercent,
  getIntlLocale,
} from "./format";

export function getDictionary(locale: Locale): Dictionary {
  return locale === "en" ? enDictionary : viDictionary;
}
