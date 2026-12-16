import type { SkuSummary } from "@/lib/reconcile/types";

/**
 * Produces an order-independent signature of the active SKU set so editing unit COGS
 * does NOT change the signature, whereas loading a new file or changing date filters does.
 */
export function getSkuSetSignature(
  skus: readonly Pick<SkuSummary, "skuCode">[]
): string {
  if (skus.length === 0) return "";
  return skus
    .map((s) => s.skuCode)
    .slice()
    .sort()
    .join("\u0000");
}

/**
 * Orders live-computed SKU summaries using a previously pinned skuCode sequence
 * so editing a SKU's COGS input does not cause the row to jump away mid-typing.
 */
export function orderSkusByPinnedCodes(
  skus: readonly SkuSummary[],
  pinnedCodes: readonly string[] | null
): SkuSummary[] {
  if (!pinnedCodes || pinnedCodes.length === 0) {
    return skus.slice();
  }

  const byCode = new Map<string, SkuSummary>();
  for (const sku of skus) {
    byCode.set(sku.skuCode, sku);
  }

  const ordered: SkuSummary[] = [];
  const used = new Set<string>();

  for (const code of pinnedCodes) {
    const item = byCode.get(code);
    if (item && !used.has(code)) {
      ordered.push(item);
      used.add(code);
    }
  }

  for (const sku of skus) {
    if (!used.has(sku.skuCode)) {
      ordered.push(sku);
    }
  }

  return ordered;
}

/**
 * Returns true when the live profit/loss sort order differs from the frozen pinned order.
 */
export function isSkuOrderOutOfSync(
  skus: readonly SkuSummary[],
  pinnedCodes: readonly string[] | null
): boolean {
  if (!pinnedCodes || pinnedCodes.length === 0 || skus.length <= 1) {
    return false;
  }
  const ordered = orderSkusByPinnedCodes(skus, pinnedCodes);
  if (ordered.length !== skus.length) return true;
  for (let i = 0; i < skus.length; i++) {
    if (ordered[i].skuCode !== skus[i].skuCode) {
      return true;
    }
  }
  return false;
}
