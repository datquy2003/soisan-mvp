const FORMULA_PREFIX_PATTERN = /^[\t\r\n ]*[=+\-@]/;
const CONTROL_CHARS_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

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
