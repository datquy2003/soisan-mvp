import type { Locale } from "@/lib/i18n/types";
import {
  FIELD_LABELS,
  type CanonicalField,
  type ColumnMapping,
} from "@/lib/reconcile/types";

export const REQUIRED_MAPPER_FIELDS: readonly CanonicalField[] = [
  "orderId",
  "gmv",
  "netPayout",
];

export const ADVANCED_MAPPER_FIELDS: readonly CanonicalField[] = [
  "platformFeeInfra",
  "sellerCoinCashback",
  "returnFee",
  "platformSubsidy",
];

export const CORE_OPTIONAL_MAPPER_FIELDS: readonly CanonicalField[] = (
  Object.keys(FIELD_LABELS) as CanonicalField[]
).filter(
  (f) =>
    !REQUIRED_MAPPER_FIELDS.includes(f) && !ADVANCED_MAPPER_FIELDS.includes(f)
);

export interface MapperSummary {
  matchedCount: number;
  totalCount: number;
  requiredMatchedCount: number;
  requiredTotalCount: number;
  missingRequiredFields: CanonicalField[];
  hasRequiredFields: boolean;
  hasDuplicates: boolean;
  isValid: boolean;
  duplicateColumnCount: number;
}

/**
 * Extracts up to `maxSamples` unique non-empty preview values for each Excel column
 * from the first 25 rows so users can visually confirm what data sits inside a column.
 */
export function extractColumnSampleValues(
  rawRows: readonly Record<string, unknown>[],
  headers: readonly string[],
  maxSamples = 2
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const scanLimit = Math.min(rawRows.length, 25);

  for (const header of headers) {
    const samples: string[] = [];
    for (let i = 0; i < scanLimit && samples.length < maxSamples; i++) {
      const raw = rawRows[i]?.[header];
      if (raw === null || raw === undefined) continue;
      const text = String(raw).trim();
      if (!text) continue;
      const formatted = text.length > 28 ? `${text.slice(0, 27)}…` : text;
      if (!samples.includes(formatted)) {
        samples.push(formatted);
      }
    }
    result[header] = samples;
  }

  return result;
}

/**
 * Detects Excel headers accidentally mapped to 2 or more canonical fields
 * (e.g. mapping the same fee column to both Fixed Fee and Service Fee).
 */
export function findDuplicateMappedColumns(
  mapping: ColumnMapping
): Record<string, CanonicalField[]> {
  const byHeader = new Map<string, CanonicalField[]>();
  const fields = Object.keys(FIELD_LABELS) as CanonicalField[];

  for (const field of fields) {
    const header = mapping[field];
    if (!header) continue;
    const list = byHeader.get(header) ?? [];
    list.push(field);
    byHeader.set(header, list);
  }

  const duplicates: Record<string, CanonicalField[]> = {};
  for (const [header, mappedFields] of byHeader.entries()) {
    if (mappedFields.length >= 2) {
      duplicates[header] = mappedFields;
    }
  }
  return duplicates;
}

export function getMapperSummary(mapping: ColumnMapping): MapperSummary {
  const fields = Object.keys(FIELD_LABELS) as CanonicalField[];
  let matchedCount = 0;
  for (const field of fields) {
    if (mapping[field]) matchedCount++;
  }

  const missingRequiredFields = REQUIRED_MAPPER_FIELDS.filter(
    (f) => !mapping[f]
  );
  const duplicates = findDuplicateMappedColumns(mapping);
  const duplicateColumnCount = Object.keys(duplicates).length;
  const hasRequiredFields = missingRequiredFields.length === 0;
  const hasDuplicates = duplicateColumnCount > 0;

  return {
    matchedCount,
    totalCount: fields.length,
    requiredMatchedCount:
      REQUIRED_MAPPER_FIELDS.length - missingRequiredFields.length,
    requiredTotalCount: REQUIRED_MAPPER_FIELDS.length,
    missingRequiredFields,
    hasRequiredFields,
    hasDuplicates,
    isValid: hasRequiredFields && !hasDuplicates,
    duplicateColumnCount,
  };
}

/**
 * Detects when a user accidentally drops an Order List report ("Danh sách Đơn hàng" /
 * "Quản lý đơn hàng" — which has orderId + completedDate/orderStatus but NO netPayout
 * and NO platform fee columns) into the primary Income/Settlement dropzone.
 */
export function looksLikeOrderListReport(mapping: ColumnMapping): boolean {
  if (mapping.netPayout) return false;
  if (!mapping.orderId) return false;

  const hasAnyFeeOrTax = Boolean(
    mapping.platformFeeFixed ||
      mapping.platformFeePayment ||
      mapping.platformFeeService ||
      mapping.platformFeeInfra ||
      mapping.affiliateFee ||
      mapping.taxWithheld
  );
  if (hasAnyFeeOrTax) return false;

  return Boolean(mapping.completedDate || mapping.orderStatus);
}

/**
 * Applies a shop's previously saved column template ONLY for headers that actually exist
 * in the newly uploaded Excel sheet — safely falling back to auto-detection otherwise.
 */
export function applySavedShopColumnMap(
  suggestedMapping: ColumnMapping,
  savedCustomMap: Partial<ColumnMapping> | null | undefined,
  headers: readonly string[]
): { mapping: ColumnMapping; appliedCount: number } {
  if (!savedCustomMap || headers.length === 0) {
    return { mapping: suggestedMapping, appliedCount: 0 };
  }

  const headerSet = new Set(headers);
  const merged: ColumnMapping = { ...suggestedMapping };
  let appliedCount = 0;

  for (const field of Object.keys(FIELD_LABELS) as CanonicalField[]) {
    const savedHeader = savedCustomMap[field];
    if (typeof savedHeader === "string" && headerSet.has(savedHeader)) {
      if (merged[field] !== savedHeader) {
        merged[field] = savedHeader;
      }
      appliedCount++;
    }
  }

  return { mapping: merged, appliedCount };
}

/**
 * Strips empty/null fields before persisting a shop's custom column map to PostgreSQL JSONB.
 */
export function serializeShopColumnMap(
  mapping: ColumnMapping
): Partial<ColumnMapping> {
  const out: Partial<ColumnMapping> = {};
  for (const field of Object.keys(FIELD_LABELS) as CanonicalField[]) {
    const val = mapping[field];
    if (typeof val === "string" && val.trim().length > 0) {
      out[field] = val;
    }
  }
  return out;
}

const ENGLISH_HEADER_VI_HINTS: Record<string, string> = {
  "order/adjustment id": "Mã đơn hàng / Điều chỉnh",
  "order/adjustment": "Mã đơn hàng / Điều chỉnh",
  "order id": "Mã đơn hàng",
  "order sn": "Mã đơn hàng",
  "seller sku": "Mã SKU phân loại",
  "sku id": "Mã SKU phân loại",
  sku: "Mã SKU phân loại",
  "sku reference no": "Mã SKU phân loại",
  "product name": "Tên sản phẩm",
  "sku name": "Tên phân loại hàng",
  quantity: "Số lượng",
  "order created time": "Ngày đặt hàng",
  "created time": "Ngày đặt hàng",
  "order creation date": "Ngày đặt hàng",
  "delivered time": "Thời gian hoàn thành đơn",
  "order completed time": "Thời gian hoàn thành đơn",
  "completed time": "Thời gian hoàn thành đơn",
  "delivery time": "Thời gian giao hàng",
  "rts time": "Thời gian bàn giao vận chuyển",
  "order settled time": "Ngày quyết toán",
  "statement date": "Ngày quyết toán",
  "settled time": "Ngày quyết toán",
  "payout completed date": "Ngày hoàn thành thanh toán",
  type: "Loại giao dịch",
  "order status": "Trạng thái đơn hàng",
  "order substatus": "Trạng thái chi tiết đơn",
  "subtotal after seller discounts": "Doanh thu sau giảm giá Shop",
  "subtotal before discounts": "Doanh thu gốc trước giảm giá",
  "sku subtotal after discount": "Doanh thu SKU sau giảm giá",
  "sku subtotal before discount": "Doanh thu SKU trước giảm giá",
  "gross sales": "Tổng doanh thu bán hàng",
  "product price": "Giá sản phẩm",
  "order amount": "Tổng giá trị đơn hàng",
  "seller discounts": "Mã giảm giá của Shop",
  "seller voucher": "Mã giảm giá của Shop",
  "seller coin cashback": "Hoàn xu người bán",
  "coin cashback": "Hoàn xu người bán",
  "return fee": "Phí hoàn hàng",
  "customer paid return shipping fee": "Phí vận chuyển hoàn hàng",
  "platform discounts": "Sàn trợ giá / Hoàn bù",
  "platform discount": "Sàn trợ giá / Hoàn bù",
  "tiktok shop subsidy": "TikTok Shop trợ giá",
  "platform subsidy": "Sàn trợ giá / Hoàn bù",
  "tiktok shop commission fee": "Phí hoa hồng TikTok Shop",
  "platform commission fee": "Phí hoa hồng sàn",
  "commission fee": "Phí cố định / Hoa hồng",
  "transaction fee": "Phí thanh toán / Giao dịch",
  "sfp service fee": "Phí dịch vụ SFP",
  "shipping fee program service fee": "Phí dịch vụ gói Freeship",
  "voucher xtra service fee": "Phí dịch vụ Voucher Xtra",
  "service fee": "Phí dịch vụ sàn",
  "order processing fee": "Phí xử lý đơn hàng",
  "infrastructure fee": "Phí hạ tầng",
  "affiliate commission": "Hoa hồng Affiliate",
  "affiliate partner commission": "Hoa hồng đối tác Affiliate",
  "affiliate shop ads commission": "Hoa hồng Affiliate Quảng cáo",
  "shipping fee difference": "Chênh lệch phí vận chuyển",
  "actual shipping fee": "Phí vận chuyển thực tế",
  "seller shipping fee": "Phí vận chuyển Shop chịu",
  "return shipping fee": "Phí vận chuyển hoàn hàng",
  "tax withheld": "Thuế sàn khấu trừ hộ",
  "vat and pit withheld": "Thuế GTGT & TNCN khấu trừ hộ",
  "withholding tax": "Thuế sàn khấu trừ hộ",
  "total settlement amount": "Tổng tiền thực nhận về ví",
  "settlement amount": "Số tiền quyết toán",
  "total released amount": "Tổng tiền đã thanh toán",
};

const VIETNAMESE_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

function normalizeEnglishHeaderLookupKey(header: string): string {
  return header
    .trim()
    .replace(/\s*\(\d+\)\s*$/, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\.+$/, "")
    .trim();
}

/**
 * Returns a Vietnamese explanation for known English marketplace Excel headers
 * (e.g. TikTok Shop native English exports) while returning null for already-Vietnamese headers.
 */
export function getVietnameseHeaderHint(header: string): string | null {
  const trimmed = header.trim();
  if (!trimmed || VIETNAMESE_DIACRITIC_RE.test(trimmed)) return null;
  const key = normalizeEnglishHeaderLookupKey(trimmed);
  return ENGLISH_HEADER_VI_HINTS[key] ?? null;
}

/**
 * Formats an Excel column header for dropdown display in ColumnMapperModal:
 * - In English UI (`locale === "en"`), always keeps original header clean without Vietnamese suffixes.
 * - In Vietnamese UI (`locale === "vi"`): already Vietnamese headers stay verbatim;
 *   known English TikTok/Shopee headers display "Tiếng Việt (Original English)"
 *   while keeping `<option value={header}>` untouched.
 */
export function formatExcelHeaderOptionLabel(
  header: string,
  locale: Locale = "vi"
): string {
  if (locale === "en") return header;
  const hint = getVietnameseHeaderHint(header);
  if (!hint) return header;
  return `${hint} (${header})`;
}

/**
 * Counts how many headers in the current Excel sheet have English->Vietnamese annotations.
 */
export function countTranslatedEnglishHeaders(
  headers: readonly string[]
): number {
  let count = 0;
  for (const h of headers) {
    if (getVietnameseHeaderHint(h)) count++;
  }
  return count;
}
