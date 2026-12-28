import * as XLSX from "xlsx";
import {
  SHOPEE_COLUMN_ALIASES,
  SHOPEE_PREFERRED_SHEETS,
  normalizeShopeeStatus,
} from "@/lib/parsers/shopee";
import {
  TIKTOK_COLUMN_ALIASES,
  TIKTOK_PREFERRED_SHEETS,
  normalizeTikTokStatus,
} from "@/lib/parsers/tiktok";
import type {
  CanonicalField,
  ColumnMapping,
  NormalizedOrder,
  ParsedSheetPreview,
  Platform,
} from "@/lib/reconcile/types";
import {
  assertExcelBufferSize,
  assertExcelRowCount,
  isDangerousObjectKey,
  sanitizeExcelHeaderKey,
} from "@/lib/security/excel-safety";

export function normalizeHeaderText(input: unknown): string {
  return String(input ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9/\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse Vietnamese & international currency/numeric cells accurately into VND numbers.
 * Handles: -15000, "-15,000", "1.250.000", "₫ 45,000", "(12,000)", "150000.00"
 */
export function parseVndNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value) : 0;
  }
  if (value === null || value === undefined) return 0;

  let str = String(value).trim();
  if (!str || str === "-" || str === "--" || str.toLowerCase() === "n/a") {
    return 0;
  }

  let isNegative = false;
  if (str.startsWith("(") && str.endsWith(")")) {
    isNegative = true;
    str = str.slice(1, -1).trim();
  }
  if (str.startsWith("-")) {
    isNegative = !isNegative;
    str = str.slice(1).trim();
  }

  // Strip currency symbols and spaces
  str = str.replace(/[₫đvndVNĐ\s]/gi, "");

  if (!str) return 0;

  const dotCount = (str.match(/\./g) || []).length;
  const commaCount = (str.match(/,/g) || []).length;

  let cleaned = str;

  if (dotCount > 0 && commaCount > 0) {
    // Whichever separator appears last is decimal if followed by 1-2 digits
    const lastDot = str.lastIndexOf(".");
    const lastComma = str.lastIndexOf(",");
    if (lastDot > lastComma && str.length - lastDot - 1 <= 2) {
      cleaned = str.replace(/,/g, "");
    } else if (lastComma > lastDot && str.length - lastComma - 1 <= 2) {
      cleaned = str.replace(/\./g, "").replace(",", ".");
    } else {
      cleaned = str.replace(/[.,]/g, "");
    }
  } else if (dotCount > 1) {
    // e.g. 1.250.000 -> thousands separators
    cleaned = str.replace(/\./g, "");
  } else if (commaCount > 1) {
    // e.g. 1,250,000 -> thousands separators
    cleaned = str.replace(/,/g, "");
  } else if (dotCount === 1) {
    const decimals = str.length - str.indexOf(".") - 1;
    // In VND, .000 is thousands separator; .00 or .5 is decimal
    cleaned = decimals === 3 ? str.replace(".", "") : str;
  } else if (commaCount === 1) {
    const decimals = str.length - str.indexOf(",") - 1;
    cleaned = decimals === 3 ? str.replace(",", "") : str.replace(",", ".");
  }

  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  const rounded = Math.round(parsed);
  return isNegative ? -Math.abs(rounded) : rounded;
}

export function parseDateString(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number" && value > 20000 && value < 70000) {
    // Excel serial date
    const date = XLSX.SSF.parse_date_code(value);
    if (date) {
      const m = String(date.m).padStart(2, "0");
      const d = String(date.d).padStart(2, "0");
      return `${date.y}-${m}-${d}`;
    }
  }
  const str = String(value).trim();
  // Match YYYY-MM-DD
  const isoMatch = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }
  // Match DD/MM/YYYY or DD-MM-YYYY
  const vnMatch = str.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (vnMatch) {
    return `${vnMatch[3]}-${vnMatch[2].padStart(2, "0")}-${vnMatch[1].padStart(2, "0")}`;
  }
  return str.slice(0, 10);
}

/**
 * Generic headers allowed ONLY as exact matches (never substring matches) so simple CSVs
 * like "Phi van chuyen" map safely to `shippingDiff` without ever hijacking buyer-paid
 * or estimated shipping columns ("Phi van chuyen nguoi mua tra", "Phi van chuyen uoc tinh").
 */
const EXACT_ONLY_FIELD_ALIASES: Partial<Record<CanonicalField, string[]>> = {
  shippingDiff: ["phi van chuyen", "shipping fee"],
};

const RETURN_FEE_HINT_KEYWORDS = [
  "hoan",
  "tra hang",
  "return",
  "reverse",
  "refund",
];

function isSafePartialFieldMatch(
  field: CanonicalField,
  normHeader: string,
  alias: string
): boolean {
  if (!normHeader || !normHeader.includes(alias)) return false;
  if (
    field === "returnFee" &&
    !RETURN_FEE_HINT_KEYWORDS.some((kw) => normHeader.includes(kw))
  ) {
    return false;
  }
  return true;
}

function scoreHeadersForPlatform(
  headers: string[],
  platform: Platform
): { score: number; mapping: ColumnMapping } {
  const aliases =
    platform === "shopee" ? SHOPEE_COLUMN_ALIASES : TIKTOK_COLUMN_ALIASES;
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: normalizeHeaderText(h),
  }));

  const mapping: ColumnMapping = {
    orderId: null,
    skuCode: null,
    productName: null,
    quantity: null,
    orderDate: null,
    completedDate: null,
    settlementDate: null,
    orderStatus: null,
    gmv: null,
    sellerVoucher: null,
    sellerCoinCashback: null,
    returnFee: null,
    platformSubsidy: null,
    platformFeeFixed: null,
    platformFeePayment: null,
    platformFeeService: null,
    platformFeeInfra: null,
    affiliateFee: null,
    shippingDiff: null,
    taxWithheld: null,
    netPayout: null,
  };

  let score = 0;
  const usedHeaders = new Set<string>();
  const fields = Object.keys(aliases) as CanonicalField[];

  // Pass 1 (Global Exact Match): match exact normalized aliases across ALL fields first
  // so no earlier field's partial match can steal an exact column belonging to a later field.
  for (const field of fields) {
    const exactCandidates = [
      ...aliases[field],
      ...(EXACT_ONLY_FIELD_ALIASES[field] ?? []),
    ];
    for (const alias of exactCandidates) {
      const exact = normalizedHeaders.find(
        (h) => !usedHeaders.has(h.raw) && h.norm === alias
      );
      if (exact) {
        mapping[field] = exact.raw;
        usedHeaders.add(exact.raw);
        score += 3;
        break;
      }
    }
  }

  // Pass 2 (Safe Directional Partial Match): only match when the header contains the alias
  // (never the reverse `alias.includes(h.norm)`, which previously caused generic "Phi van chuyen"
  // to be misclassified under "phi van chuyen hoan hang" -> returnFee).
  for (const field of fields) {
    if (mapping[field]) continue;
    for (const alias of aliases[field]) {
      const partial = normalizedHeaders.find(
        (h) =>
          !usedHeaders.has(h.raw) &&
          isSafePartialFieldMatch(field, h.norm, alias)
      );
      if (partial) {
        mapping[field] = partial.raw;
        usedHeaders.add(partial.raw);
        score += 1;
        break;
      }
    }
  }

  return { score, mapping };
}

function selectBestSheet(
  sheetNames: string[],
  preferredPlatform?: Platform
): string {
  const preferred =
    preferredPlatform === "tiktok"
      ? [...TIKTOK_PREFERRED_SHEETS, ...SHOPEE_PREFERRED_SHEETS]
      : [...SHOPEE_PREFERRED_SHEETS, ...TIKTOK_PREFERRED_SHEETS];

  for (const name of sheetNames) {
    const norm = normalizeHeaderText(name);
    if (preferred.some((p) => norm.includes(p))) {
      return name;
    }
  }
  return sheetNames[0];
}

/**
 * Converts a 0-based column index into standard Excel column letters (0 -> A, 1 -> B, 25 -> Z, 26 -> AA).
 */
export function indexToExcelColumnLetter(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let letters = "";
  while (true) {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
    if (n < 0) break;
  }
  return letters;
}

export function parseExcelWorkbook(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
  preferredPlatform?: Platform,
  explicitSheetName?: string
): ParsedSheetPreview {
  assertExcelBufferSize(data);
  const isCsv = fileName.trim().toLowerCase().endsWith(".csv");
  const workbook = XLSX.read(data, {
    type: "array",
    codepage: 65001,
    raw: isCsv,
  });
  const sheetName =
    explicitSheetName && workbook.SheetNames.includes(explicitSheetName)
      ? explicitSheetName
      : selectBestSheet(workbook.SheetNames, preferredPlatform);

  const worksheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: "",
    blankrows: true,
  });
  assertExcelRowCount(matrix.length);

  // Scan up to 25 rows to locate the true header row (Shopee has 4-6 metadata rows on top)
  let bestRowIdx = 0;
  let bestScore = -1;
  let bestPlatform: Platform = preferredPlatform ?? "shopee";
  let bestMapping: ColumnMapping = scoreHeadersForPlatform([], bestPlatform).mapping;

  const hasCoreFields = (m: ColumnMapping): boolean =>
    Boolean(m.orderId && m.gmv && m.netPayout);

  const scanLimit = Math.min(25, matrix.length);
  for (let i = 0; i < scanLimit; i++) {
    const rowCells = (matrix[i] || []).map((c) => String(c ?? "").trim());
    const nonEmpty = rowCells.filter(Boolean);
    if (nonEmpty.length < 3) continue;

    const shopeeEval = scoreHeadersForPlatform(rowCells, "shopee");
    const tiktokEval = scoreHeadersForPlatform(rowCells, "tiktok");

    let chosenPlatform: Platform;
    if (!preferredPlatform) {
      chosenPlatform =
        tiktokEval.score > shopeeEval.score ? "tiktok" : "shopee";
    } else {
      const prefEval =
        preferredPlatform === "tiktok" ? tiktokEval : shopeeEval;
      const otherPlatform: Platform =
        preferredPlatform === "tiktok" ? "shopee" : "tiktok";
      const otherEval = otherPlatform === "tiktok" ? tiktokEval : shopeeEval;

      // Auto-correct platform if user forgot to switch Shopee/TikTok toggle
      // and the other platform clearly matches the spreadsheet headers.
      const otherClearlyMatches =
        otherEval.score >= prefEval.score + 6 ||
        (hasCoreFields(otherEval.mapping) && !hasCoreFields(prefEval.mapping));

      chosenPlatform = otherClearlyMatches ? otherPlatform : preferredPlatform;
    }

    const chosenEval =
      chosenPlatform === "tiktok" ? tiktokEval : shopeeEval;

    if (chosenEval.score > bestScore) {
      bestScore = chosenEval.score;
      bestRowIdx = i;
      bestPlatform = chosenPlatform;
      bestMapping = chosenEval.mapping;
    }
  }

  const headerRow = (matrix[bestRowIdx] || []).map((c, idx) => {
    const text = String(c ?? "").trim();
    const fallback = `Cột ${indexToExcelColumnLetter(idx)} (trống tiêu đề)`;
    return sanitizeExcelHeaderKey(text, fallback);
  });

  // Deduplicate identical header names safely using Map (immune to Object.prototype collisions like 'toString')
  const seenCount = new Map<string, number>();
  const headers = headerRow.map((h) => {
    const next = (seenCount.get(h) ?? 0) + 1;
    seenCount.set(h, next);
    return next > 1 ? `${h} (${next})` : h;
  });

  const rawRows: Record<string, unknown>[] = [];
  for (let r = bestRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const hasAnyValue = rowArr.some(
      (cell) => cell !== null && cell !== undefined && String(cell).trim() !== ""
    );
    if (!hasAnyValue) continue;

    const obj = Object.create(null) as Record<string, unknown>;
    headers.forEach((h, idx) => {
      obj[h] = rowArr[idx] ?? "";
    });
    rawRows.push(obj);
  }

  return {
    fileName,
    sheetName,
    allSheetNames: workbook.SheetNames,
    headerRowIndex: bestRowIdx,
    headers,
    rawRows,
    suggestedMapping: bestMapping,
    detectedPlatform: bestPlatform,
  };
}

const SELLER_PAID_SHIPPING_HEADERS = [
  "phi van chuyen nguoi ban chiu",
  "phi van chuyen tra hang",
  "return shipping fee",
  "phi van chuyen hoan",
];

function isSellerPaidShippingHeader(columnName: string | null): boolean {
  if (!columnName) return false;
  const norm = normalizeHeaderText(columnName);
  return SELLER_PAID_SHIPPING_HEADERS.some(
    (alias) => norm === alias || norm.includes(alias)
  );
}

/**
 * Determine if a fee column uses negative numbers for charges (common in Shopee & TikTok settlement files).
 * Prioritizes completed orders so fee refunds (positive) on returned orders never invert the convention
 * on small datasets. Falls back to all rows if completed rows have no non-zero values (e.g. returnFee).
 */
function detectNegativeFeeConvention(
  rawRows: Record<string, unknown>[],
  columnName: string | null,
  statusColumn: string | null,
  platform: Platform
): boolean {
  if (!columnName) return false;
  let completedNeg = 0;
  let completedPos = 0;
  let allNeg = 0;
  let allPos = 0;

  for (const row of rawRows) {
    const val = parseVndNumber(row[columnName]);
    if (val === 0) continue;

    if (val < 0) allNeg++;
    else allPos++;

    if (statusColumn) {
      const rawStatus = String(row[statusColumn] ?? "").trim();
      const status =
        platform === "tiktok"
          ? normalizeTikTokStatus(rawStatus)
          : normalizeShopeeStatus(rawStatus);
      if (status === "completed") {
        if (val < 0) completedNeg++;
        else completedPos++;
      }
    }
  }

  if (completedNeg + completedPos > 0) {
    return completedNeg > completedPos;
  }
  return allNeg > allPos;
}

/**
 * If shippingDiff mapped to an explicit seller-paid shipping charge column (not a +/- difference column)
 * and the file stores charges as positive numbers, negate them so shippingDiff < 0 always means shop paid.
 */
function shouldNegatePositiveShippingCharge(
  rawRows: Record<string, unknown>[],
  columnName: string | null
): boolean {
  if (!isSellerPaidShippingHeader(columnName) || !columnName) return false;
  let negCount = 0;
  let posCount = 0;
  for (const row of rawRows) {
    const val = parseVndNumber(row[columnName]);
    if (val < 0) negCount++;
    else if (val > 0) posCount++;
  }
  return posCount > negCount;
}

export function extractNormalizedOrders(
  rawRows: Record<string, unknown>[],
  mapping: ColumnMapping,
  platform: Platform
): NormalizedOrder[] {
  const flipFixed = detectNegativeFeeConvention(
    rawRows,
    mapping.platformFeeFixed,
    mapping.orderStatus,
    platform
  );
  const flipPayment = detectNegativeFeeConvention(
    rawRows,
    mapping.platformFeePayment,
    mapping.orderStatus,
    platform
  );
  const flipService = detectNegativeFeeConvention(
    rawRows,
    mapping.platformFeeService,
    mapping.orderStatus,
    platform
  );
  const flipInfra = detectNegativeFeeConvention(
    rawRows,
    mapping.platformFeeInfra,
    mapping.orderStatus,
    platform
  );
  const flipAffiliate = detectNegativeFeeConvention(
    rawRows,
    mapping.affiliateFee,
    mapping.orderStatus,
    platform
  );
  const flipTax = detectNegativeFeeConvention(
    rawRows,
    mapping.taxWithheld,
    mapping.orderStatus,
    platform
  );
  const flipVoucher = detectNegativeFeeConvention(
    rawRows,
    mapping.sellerVoucher,
    mapping.orderStatus,
    platform
  );
  const flipCoinCashback = detectNegativeFeeConvention(
    rawRows,
    mapping.sellerCoinCashback,
    mapping.orderStatus,
    platform
  );
  const flipReturnFee = detectNegativeFeeConvention(
    rawRows,
    mapping.returnFee,
    mapping.orderStatus,
    platform
  );
  const negatePositiveShipping = shouldNegatePositiveShippingCharge(
    rawRows,
    mapping.shippingDiff
  );

  const normalizeCharge = (rawVal: unknown, shouldFlip: boolean): number => {
    const num = parseVndNumber(rawVal);
    return shouldFlip ? -num : num;
  };

  const orders: NormalizedOrder[] = [];

  for (const row of rawRows) {
    const orderIdRaw = mapping.orderId ? String(row[mapping.orderId] ?? "").trim() : "";
    if (!orderIdRaw) continue;
    // Skip summary/total footer rows
    const normOrderId = normalizeHeaderText(orderIdRaw);
    if (
      normOrderId === "tong" ||
      normOrderId === "tong cong" ||
      normOrderId === "total" ||
      normOrderId.startsWith("tong ")
    ) {
      continue;
    }

    const rawStatus = mapping.orderStatus
      ? String(row[mapping.orderStatus] ?? "").trim()
      : "";
    const orderStatus =
      platform === "tiktok"
        ? normalizeTikTokStatus(rawStatus)
        : normalizeShopeeStatus(rawStatus);

    const skuCode =
      (mapping.skuCode ? String(row[mapping.skuCode] ?? "").trim() : "") ||
      "CHUA-CO-SKU";
    const productName =
      (mapping.productName ? String(row[mapping.productName] ?? "").trim() : "") ||
      skuCode;
    const quantityRaw = mapping.quantity ? parseVndNumber(row[mapping.quantity]) : 1;
    const quantity = quantityRaw > 0 ? quantityRaw : 1;

    orders.push({
      orderId: orderIdRaw,
      skuCode,
      productName,
      quantity,
      orderDate: mapping.orderDate ? parseDateString(row[mapping.orderDate]) : "",
      completedDate: mapping.completedDate
        ? parseDateString(row[mapping.completedDate])
        : "",
      settlementDate: mapping.settlementDate
        ? parseDateString(row[mapping.settlementDate])
        : "",
      orderStatus,
      rawStatus: rawStatus || "Hoàn thành",
      gmv: mapping.gmv ? Math.abs(parseVndNumber(row[mapping.gmv])) : 0,
      sellerVoucher: Math.max(
        0,
        mapping.sellerVoucher
          ? normalizeCharge(row[mapping.sellerVoucher], flipVoucher)
          : 0
      ),
      sellerCoinCashback: Math.max(
        0,
        mapping.sellerCoinCashback
          ? normalizeCharge(row[mapping.sellerCoinCashback], flipCoinCashback)
          : 0
      ),
      returnFee: Math.max(
        0,
        mapping.returnFee
          ? normalizeCharge(row[mapping.returnFee], flipReturnFee)
          : 0
      ),
      platformSubsidy: Math.max(
        0,
        mapping.platformSubsidy ? parseVndNumber(row[mapping.platformSubsidy]) : 0
      ),
      platformFeeFixed: mapping.platformFeeFixed
        ? normalizeCharge(row[mapping.platformFeeFixed], flipFixed)
        : 0,
      platformFeePayment: mapping.platformFeePayment
        ? normalizeCharge(row[mapping.platformFeePayment], flipPayment)
        : 0,
      platformFeeService: mapping.platformFeeService
        ? normalizeCharge(row[mapping.platformFeeService], flipService)
        : 0,
      platformFeeInfra: mapping.platformFeeInfra
        ? normalizeCharge(row[mapping.platformFeeInfra], flipInfra)
        : 0,
      affiliateFee: mapping.affiliateFee
        ? normalizeCharge(row[mapping.affiliateFee], flipAffiliate)
        : 0,
      shippingDiff: mapping.shippingDiff
        ? (() => {
            const rawShip = parseVndNumber(row[mapping.shippingDiff]);
            return negatePositiveShipping && rawShip > 0 ? -rawShip : rawShip;
          })()
        : 0,
      taxWithheld: Math.max(
        0,
        mapping.taxWithheld
          ? normalizeCharge(row[mapping.taxWithheld], flipTax)
          : 0
      ),
      netPayout: mapping.netPayout ? parseVndNumber(row[mapping.netPayout]) : 0,
    });
  }

  return orders;
}

/**
 * Parse a 2-column SKU COGS Excel/CSV file (Mã SKU, Giá vốn).
 */
export function parseSkuCogsFile(
  data: ArrayBuffer | Uint8Array,
  fileName = ""
): Record<string, number> {
  assertExcelBufferSize(data);
  const isCsv = fileName.trim().toLowerCase().endsWith(".csv");
  const workbook = XLSX.read(data, {
    type: "array",
    codepage: 65001,
    raw: isCsv,
  });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
  });
  assertExcelRowCount(rows.length);

  const result: Record<string, number> = {};
  if (rows.length === 0) return result;

  const keys = Object.keys(rows[0]);
  const skuKey =
    keys.find((k) => {
      const n = normalizeHeaderText(k);
      return n.includes("sku") || n.includes("ma hang") || n.includes("ma sp");
    }) ?? keys[0];

  const costKey =
    keys.find((k) => {
      const n = normalizeHeaderText(k);
      return (
        n.includes("gia von") ||
        n.includes("cogs") ||
        n.includes("cost") ||
        n.includes("gia nhap")
      );
    }) ?? keys[1];

  if (!skuKey || !costKey) return result;

  for (const row of rows) {
    const sku = String(row[skuKey] ?? "").trim();
    const cost = Math.max(0, parseVndNumber(row[costKey]));
    if (sku && !isDangerousObjectKey(sku)) {
      result[sku] = cost;
    }
  }
  return result;
}
