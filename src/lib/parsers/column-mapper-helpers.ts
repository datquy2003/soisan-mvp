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
