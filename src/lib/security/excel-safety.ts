import type { Locale } from "@/lib/i18n/types";
import { formatNumber } from "@/lib/i18n/format";

const FORMULA_PREFIX_PATTERN = /^[\t\r\n ]*[=+\-@]/;
const CONTROL_CHARS_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export const MAX_EXCEL_FILE_BYTES = 25 * 1024 * 1024; // 25 MB safety cap
export const MAX_EXCEL_ROWS = 100_000; // 100,000 rows safety cap

const DANGEROUS_OBJECT_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

/**
 * Neutralizes Excel / Spreadsheet Formula Injection (CWE-1236) on untrusted string cells
 * (e.g. product names, order IDs, SKU codes, filenames, shop names, brand names).
 *
 * Leading `=`, `+`, `-`, `@` (even after tabs/spaces/newlines) are prefixed with `'`
 * so Excel, LibreOffice, and Google Sheets treat them strictly as literal text.
 */
export function sanitizeExcelText(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const cleaned = String(value).replace(CONTROL_CHARS_PATTERN, "");
  if (!cleaned) return "";
  if (FORMULA_PREFIX_PATTERN.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

export function isDangerousObjectKey(key: string): boolean {
  return DANGEROUS_OBJECT_KEYS.has(key);
}

/**
 * Guards against prototype-polluting or Object.prototype colliding Excel column headers.
 */
export function sanitizeExcelHeaderKey(
  rawHeader: string,
  fallbackPrefix: string
): string {
  const trimmed = rawHeader.trim();
  if (!trimmed) return fallbackPrefix;
  if (isDangerousObjectKey(trimmed)) {
    return `${fallbackPrefix} (${trimmed})`;
  }
  return trimmed;
}

/**
 * Rejects oversized Excel/CSV buffers before passing them to SheetJS to prevent client OOM / zip-bomb freezes.
 */
export function assertExcelBufferSize(
  data: ArrayBuffer | Uint8Array,
  maxBytes: number = MAX_EXCEL_FILE_BYTES,
  locale: Locale = "vi"
): void {
  const size = data.byteLength;
  if (size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(
      locale === "en"
        ? `Excel file exceeds the safe size limit (max ${maxMb} MB). Please split your report by month.`
        : `File Excel vượt quá giới hạn dung lượng an toàn (tối đa ${maxMb} MB). Vui lòng chia nhỏ kỳ dữ liệu hoặc xuất theo tháng.`
    );
  }
}

/**
 * Rejects spreadsheets exceeding the safe row cap to keep browser reconciliation responsive.
 */
export function assertExcelRowCount(
  rowCount: number,
  maxRows: number = MAX_EXCEL_ROWS,
  locale: Locale = "vi"
): void {
  if (rowCount > maxRows) {
    throw new Error(
      locale === "en"
        ? `Excel file has too many rows (max ${formatNumber(maxRows, "en")} rows/file). Please split by month for smooth processing.`
        : `File Excel có quá nhiều dòng dữ liệu (tối đa ${formatNumber(maxRows, "vi")} dòng/file). Vui lòng tách nhỏ theo tháng để xử lý mượt mà hơn.`
    );
  }
}
