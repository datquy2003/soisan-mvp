import { beforeEach, describe, expect, it } from "vitest";
import {
  createShop,
  deleteAuditSession,
  deleteShop,
  invalidateAllClientCaches,
  listShops,
  peekCachedSessionDetail,
  peekCachedSessions,
  peekCachedShopById,
  peekCachedShops,
  saveAuditSession,
  updateShop,
  updateShopCustomColumnMap,
} from "@/lib/db/audit-service";
import {
  countShopsByPlatform,
  filterShopsByPlatform,
  getShopQuotaExceededMessage,
  HISTORY_SHOP_CHIP_LIMIT,
  MAX_SHOP_NAME_LENGTH,
  paginateItems,
  shouldUseCompactHistoryShopFilter,
  SHOPS_PAGE_SIZE,
  validateShopInput,
} from "@/lib/db/shop-helpers";
import type { ShopRecord } from "@/lib/db/types";
import { reconcileOrders } from "@/lib/reconcile/engine";
import type { NormalizedOrder, Platform } from "@/lib/reconcile/types";

describe("Shop Pagination Helpers (6 shops per page)", () => {
  it("uses 6 shops per page and slices 15 shops into 3 clean pages (6 + 6 + 3)", () => {
    expect(SHOPS_PAGE_SIZE).toBe(6);
    const shops = Array.from({ length: 15 }, (_, i) => `LeDatQuy${15 - i}`);

    const page1 = paginateItems(shops, 1, SHOPS_PAGE_SIZE);
    expect(page1.page).toBe(1);
    expect(page1.totalPages).toBe(3);
    expect(page1.items).toEqual([
      "LeDatQuy15",
      "LeDatQuy14",
      "LeDatQuy13",
      "LeDatQuy12",
      "LeDatQuy11",
      "LeDatQuy10",
    ]);

    const page2 = paginateItems(shops, 2, SHOPS_PAGE_SIZE);
    expect(page2.page).toBe(2);
    expect(page2.items).toHaveLength(6);
    expect(page2.items[0]).toBe("LeDatQuy9");
    expect(page2.items[5]).toBe("LeDatQuy4");

    const page3 = paginateItems(shops, 3, SHOPS_PAGE_SIZE);
    expect(page3.page).toBe(3);
    expect(page3.items).toEqual(["LeDatQuy3", "LeDatQuy2", "LeDatQuy1"]);
  });

  it("clamps out-of-range page numbers after deleting the last shop on a page", () => {
    const sixShops = ["S1", "S2", "S3", "S4", "S5", "S6"];
    const clampedHigh = paginateItems(sixShops, 2, SHOPS_PAGE_SIZE);
    expect(clampedHigh.page).toBe(1);
    expect(clampedHigh.totalPages).toBe(1);
    expect(clampedHigh.items).toHaveLength(6);

    const clampedLow = paginateItems(sixShops, 0, SHOPS_PAGE_SIZE);
    expect(clampedLow.page).toBe(1);

    const empty = paginateItems([], 3, SHOPS_PAGE_SIZE);
    expect(empty.page).toBe(1);
    expect(empty.totalPages).toBe(1);
    expect(empty.items).toEqual([]);
  });

  it("filters shops by platform (all / shopee / tiktok) and computes accurate counts", () => {
    const sampleShops: ShopRecord[] = [
      {
        id: "1",
        userId: "u1",
        name: "Shop A",
        platform: "shopee",
        customColumnMap: {},
        createdAt: "2026-12-15T00:00:00Z",
      },
      {
        id: "2",
        userId: "u1",
        name: "Shop B",
        platform: "tiktok",
        customColumnMap: {},
        createdAt: "2026-12-15T00:00:00Z",
      },
      {
        id: "3",
        userId: "u1",
        name: "Shop C",
        platform: "tiktok",
        customColumnMap: {},
        createdAt: "2026-12-15T00:00:00Z",
      },
    ];

    expect(countShopsByPlatform(sampleShops)).toEqual({
      all: 3,
      shopee: 1,
      tiktok: 2,
    });
    expect(filterShopsByPlatform(sampleShops, "all")).toHaveLength(3);
    expect(filterShopsByPlatform(sampleShops, "shopee").map((s) => s.id)).toEqual([
      "1",
    ]);
    expect(filterShopsByPlatform(sampleShops, "tiktok").map((s) => s.id)).toEqual([
      "2",
      "3",
    ]);
  });

  it("switches history shop filter to compact dropdown only when shop count exceeds 5", () => {
    expect(HISTORY_SHOP_CHIP_LIMIT).toBe(5);
    expect(shouldUseCompactHistoryShopFilter(0)).toBe(false);
    expect(shouldUseCompactHistoryShopFilter(1)).toBe(false);
    expect(shouldUseCompactHistoryShopFilter(5)).toBe(false);
    expect(shouldUseCompactHistoryShopFilter(6)).toBe(true);
    expect(shouldUseCompactHistoryShopFilter(15)).toBe(true);
  });
});

describe("Shop Validation & Tier-Aware Quota Messages", () => {
  it("validates and trims shop name and enforces max length and valid platforms", () => {
    expect(validateShopInput("   ", "shopee")).toEqual({
      ok: false,
      error: "Vui lòng nhập tên gian hàng.",
    });

    const tooLong = "A".repeat(MAX_SHOP_NAME_LENGTH + 1);
    expect(validateShopInput(tooLong, "tiktok")).toEqual({
      ok: false,
      error: `Tên gian hàng tối đa ${MAX_SHOP_NAME_LENGTH} ký tự.`,
    });

    expect(
      validateShopInput("Shop Test", "lazada" as unknown as Platform)
    ).toEqual({
      ok: false,
      error: "Sàn không hợp lệ (chỉ hỗ trợ Shopee hoặc TikTok Shop).",
    });

    expect(validateShopInput("  LocalBrand Fashion  ", "tiktok")).toEqual({
      ok: true,
      name: "LocalBrand Fashion",
      platform: "tiktok",
    });
  });

  it("tailors shop quota messages cleanly per plan tier without telling Agency users to upgrade", () => {
    const freeMsg = getShopQuotaExceededMessage("free", 1);
    expect(freeMsg).toContain("Pro (5 shop)");
    expect(freeMsg).toContain("Agency (15 shop)");

    const proMsg = getShopQuotaExceededMessage("pro", 5);
    expect(proMsg).toContain("Agency (15 shop)");
    expect(proMsg).not.toContain("lên gói Pro");

    const agencyMsg = getShopQuotaExceededMessage("agency", 15);
    expect(agencyMsg).toContain("tối đa 15 gian hàng");
    expect(agencyMsg).not.toContain("nâng cấp");
    expect(agencyMsg).not.toContain("Pro (5 shop)");
  });
});

describe("updateShop Service (Rename, Switch Shopee <-> TikTok, Cache Sync)", () => {
  beforeEach(() => {
    invalidateAllClientCaches();
  });

  it("renames a shop while preserving customColumnMap and syncing cached sessions", async () => {
    const shop = await createShop("LeDatQuy12", "tiktok");
    await updateShopCustomColumnMap(shop.id, { orderId: "Order ID" });

    const sampleOrder: NormalizedOrder = {
      orderId: "TT-001",
      skuCode: "SKU-1",
      productName: "Áo Thun",
      quantity: 1,
      orderDate: "2026-12-01",
      settlementDate: "2026-12-05",
      orderStatus: "completed",
      rawStatus: "Completed",
      gmv: 200000,
      sellerVoucher: 0,
      platformFeeFixed: 10000,
      platformFeePayment: 5000,
      platformFeeService: 0,
      platformFeeInfra: 0,
      affiliateFee: 0,
      shippingDiff: 0,
      taxWithheld: 3000,
      netPayout: 182000,
    };
    const rec = reconcileOrders([sampleOrder], {
      platform: "tiktok",
      skuCosts: {},
    });
    const session = await saveAuditSession({
      shopId: shop.id,
      shopName: shop.name,
      fileName: "tiktok_dec.xlsx",
      result: rec,
    });

    const renamed = await updateShop(shop.id, {
      name: "  LeDatQuy15 Official  ",
      platform: "tiktok",
    });

    expect(renamed.name).toBe("LeDatQuy15 Official");
    expect(renamed.platform).toBe("tiktok");
    // Same platform -> customColumnMap preserved
    expect(renamed.customColumnMap).toEqual({ orderId: "Order ID" });

    // Caches updated synchronously
    expect(peekCachedShopById(shop.id)?.name).toBe("LeDatQuy15 Official");
    expect(
      peekCachedSessions()?.find((s) => s.id === session.id)?.shopName
    ).toBe("LeDatQuy15 Official");
    expect(peekCachedSessionDetail(session.id)?.session.shopName).toBe(
      "LeDatQuy15 Official"
    );

    // Switch platform TikTok -> Shopee: updates platform and clears stale customColumnMap
    const switched = await updateShop(shop.id, {
      name: "LeDatQuy15 Shopee",
      platform: "shopee",
    });
    expect(switched.platform).toBe("shopee");
    expect(switched.name).toBe("LeDatQuy15 Shopee");
    expect(switched.customColumnMap).toEqual({});
    expect(peekCachedShops()?.find((s) => s.id === shop.id)?.platform).toBe(
      "shopee"
    );

    const listed = await listShops();
    expect(listed.find((s) => s.id === shop.id)?.platform).toBe("shopee");

    await deleteAuditSession(session.id);
    await deleteShop(shop.id);
  });

  it("rejects empty name or unknown shop id when calling updateShop", async () => {
    const shop = await createShop("Shop Hợp Lệ", "shopee");

    await expect(
      updateShop(shop.id, { name: "   ", platform: "shopee" })
    ).rejects.toThrow("Vui lòng nhập tên gian hàng.");

    await expect(
      updateShop("non-existent-id", { name: "Shop Khác", platform: "tiktok" })
    ).rejects.toThrow("Không tìm thấy gian hàng cần cập nhật.");

    await deleteShop(shop.id);
  });
});
