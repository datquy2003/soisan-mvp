import { getIntlLocale } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/types";

const MAX_VND_INPUT = 1_000_000_000;

/**
 * Formats a ratio (e.g. 0.1489 -> "14,89%", 0.551 -> "55,1%") using Vietnamese
 * comma decimal notation for consistent financial reporting across all tabs.
 */
export function formatPercentVi(ratio: number, decimals = 1): string {
  const safeDecimals = Math.max(0, Math.min(4, Math.floor(decimals)));
  if (!Number.isFinite(ratio)) {
    return `${(0).toFixed(safeDecimals).replace(".", ",")}%`;
  }
  const pct = ratio * 100;
  const fixed = pct.toFixed(safeDecimals);
  // Avoid displaying "-0,0%" for tiny negative values that round to zero
  const normalized = Number(fixed) === 0 ? (0).toFixed(safeDecimals) : fixed;
  return `${normalized.replace(".", ",")}%`;
}

/**
 * Formats an already-scaled percentage number (e.g. 14.89 -> "14,89") with a
 * Vietnamese comma decimal separator.
 */
export function formatDecimalVi(value: number, decimals = 1): string {
  const safeDecimals = Math.max(0, Math.min(4, Math.floor(decimals)));
  if (!Number.isFinite(value)) {
    return (0).toFixed(safeDecimals).replace(".", ",");
  }
  const fixed = value.toFixed(safeDecimals);
  const normalized = Number(fixed) === 0 ? (0).toFixed(safeDecimals) : fixed;
  return normalized.replace(".", ",");
}

/**
 * Formats a numeric VND amount for editable text inputs using locale thousand
 * grouping (`vi`: "235.000", `en`: "235,000", 0 -> "0", null -> "").
 */
export function formatVndInput(
  value: number | null | undefined,
  locale: Locale = "vi"
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "";
  }
  const clamped = Math.max(0, Math.min(MAX_VND_INPUT, Math.round(value)));
  return clamped.toLocaleString(getIntlLocale(locale));
}

/**
 * Parses a user-entered VND input string (accepts "30000", "30.000", and "30,000")
 * into a non-negative integer, or null when cleared.
 */
export function parseVndInput(raw: string): number | null {
  const digits = raw.replace(/\D+/g, "");
  if (!digits) return null;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(MAX_VND_INPUT, parsed));
}
