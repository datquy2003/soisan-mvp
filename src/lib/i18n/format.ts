import type { Locale } from "./types";

export function getIntlLocale(locale: Locale = "vi"): "vi-VN" | "en-US" {
  return locale === "en" ? "en-US" : "vi-VN";
}

/**
 * Formats integer / numeric counters using locale-appropriate grouping
 * (`vi`: `1.250`, `en`: `1,250`).
 */
export function formatNumber(value: number, locale: Locale = "vi"): string {
  if (!Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString(getIntlLocale(locale));
}

/**
 * Formats decimal numbers cleanly (`vi`: `14,89`, `en`: `14.89`).
 */
export function formatDecimal(
  value: number,
  fractionDigits = 1,
  locale: Locale = "vi"
): string {
  const safeDigits = Math.max(0, Math.min(4, Math.floor(fractionDigits)));
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = safe.toFixed(safeDigits);
  const normalized = Number(fixed) === 0 ? (0).toFixed(safeDigits) : fixed;
  return locale === "en" ? normalized : normalized.replace(".", ",");
}

/**
 * Formats a ratio (0..1) as a localized percentage string
 * (`vi`: `14,9%`, `en`: `14.9%`).
 */
export function formatPercent(
  ratio: number,
  fractionDigits = 1,
  locale: Locale = "vi"
): string {
  const pct = (Number.isFinite(ratio) ? ratio : 0) * 100;
  return `${formatDecimal(pct, fractionDigits, locale)}%`;
}

/**
 * Formats a Date or ISO timestamp into a short localized date string.
 */
export function formatDate(
  value: string | Date | null | undefined,
  locale: Locale = "vi"
): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(getIntlLocale(locale));
}

/**
 * Formats a Date or ISO timestamp into a localized date + time string.
 */
export function formatDateTime(
  value: string | Date | null | undefined,
  locale: Locale = "vi"
): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(getIntlLocale(locale));
}

const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Formats YYYY-MM-DD cleanly without timezone drift:
 * - `vi`: `22/11/2026`
 * - `en`: `Nov 22, 2026`
 */
export function formatIsoDateLocalized(
  isoDate: string,
  locale: Locale = "vi"
): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  if (locale === "en") {
    const monthIdx = Number(m[2]) - 1;
    const monthName = EN_MONTHS_SHORT[monthIdx] ?? m[2];
    return `${monthName} ${Number(m[3])}, ${m[1]}`;
  }
  return `${m[3]}/${m[2]}/${m[1]}`;
}
