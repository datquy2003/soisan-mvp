import { beforeEach, describe, expect, it } from "vitest";
import {
  createShop,
  deleteAuditSession,
  deleteShop,
  invalidateAllClientCaches,
  peekCachedSessions,
} from "@/lib/db/audit-service";
import type { ShopRecord } from "@/lib/db/types";
import { getMultiFileLimits, PLANS } from "@/lib/payments/vietqr";
import {
  inspectBatchFile,
  processSingleBatchItem,
  type BatchQueueItem,
} from "@/lib/parsers/batch-runner";
import {
  buildMergedSessionFileName,
  checkMultiFileLimit,
  filterSupportedSpreadsheetFiles,
  inferPlatformFromFileName,
  mergeNormalizedOrderBatches,
  suggestShopForFileName,
} from "@/lib/parsers/multi-file-helpers";
import {
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";
import { parseExcelWorkbook } from "@/lib/parsers/common";
import type { NormalizedOrder } from "@/lib/reconcile/types";

function makeOrder(overrides: Partial<NormalizedOrder> = {}): NormalizedOrder {
  return {
    orderId: "ORD-001",
    skuCode: "SKU-A",
    productName: "Sản phẩm A",
    quantity: 1,
    orderDate: "2026-11-05",
    settlementDate: "2026-11-10",
    orderStatus: "completed",
    rawStatus: "Hoàn thành",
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
    ...overrides,
  };
}

describe("Multi-File Plan Limits (Free / Pro / Agency / Superadmin)", () => {
  it("enforces exact merge & batch limits per tier", () => {
    expect(PLANS.free.maxMergeFiles).toBe(1);
    expect(PLANS.free.maxBatchFiles).toBe(1);
    expect(PLANS.pro.maxMergeFiles).toBe(12);
    expect(PLANS.pro.maxBatchFiles).toBe(5);
    expect(PLANS.agency.maxMergeFiles).toBe(12);
    expect(PLANS.agency.maxBatchFiles).toBe(15);

    expect(getMultiFileLimits("free", "user")).toEqual({
      maxMergeFiles: 1,
      maxBatchFiles: 1,
      canMultiFile: false,
    });
    expect(getMultiFileLimits("pro", "user")).toEqual({
      maxMergeFiles: 12,
      maxBatchFiles: 5,
      canMultiFile: true,
    });
    expect(getMultiFileLimits("agency", "user")).toEqual({
      maxMergeFiles: 12,
      maxBatchFiles: 15,
      canMultiFile: true,
    });
    expect(getMultiFileLimits("free", "superadmin")).toEqual({
      maxMergeFiles: 12,
      maxBatchFiles: 15,
      canMultiFile: true,
    });
  });

  it("caps excess files cleanly via checkMultiFileLimit", () => {
    expect(checkMultiFileLimit(15, 12)).toEqual({
      allowedCount: 12,
      excessCount: 3,
      withinLimit: false,
    });
    expect(checkMultiFileLimit(5, 5)).toEqual({
      allowedCount: 5,
      excessCount: 0,
      withinLimit: true,
    });
  });
});

describe("Multi-File Merge & Cross-File Deduplication", () => {
  it("keeps multi-SKU lines within a single order AND drops overlapping rows across weekly files", () => {
    const file1Orders = [
      // Same orderId with 2 different SKUs inside file 1 -> BOTH must be preserved!
      makeOrder({ orderId: "ORD-100", skuCode: "SKU-A", gmv: 150000, netPayout: 120000 }),
      makeOrder({ orderId: "ORD-100", skuCode: "SKU-B", gmv: 100000, netPayout: 80000 }),
      // Identical adjustment row appearing twice inside file 1 -> BOTH preserved!
      makeOrder({ orderId: "ORD-101", skuCode: "SKU-C", gmv: 50000, netPayout: 40000 }),
      makeOrder({ orderId: "ORD-101", skuCode: "SKU-C", gmv: 50000, netPayout: 40000 }),
    ];

    const file2Orders = [
      // Overlapping duplicate of ORD-100 SKU-A from week 1 -> skipped!
      makeOrder({ orderId: "ORD-100", skuCode: "SKU-A", gmv: 150000, netPayout: 120000 }),
      // Overlapping duplicate of one ORD-101 row -> skipped!
      makeOrder({ orderId: "ORD-101", skuCode: "SKU-C", gmv: 50000, netPayout: 40000 }),
      // Brand new order in week 2 -> added!
      makeOrder({ orderId: "ORD-200", skuCode: "SKU-D", gmv: 300000, netPayout: 250000 }),
    ];

    const merged = mergeNormalizedOrderBatches([
      { fileName: "Tuan1.xlsx", orders: file1Orders },
      { fileName: "Tuan2.xlsx", orders: file2Orders },
    ]);

    expect(merged.totalInputRows).toBe(7);
    expect(merged.duplicateRowsSkipped).toBe(2);
    expect(merged.orders).toHaveLength(5);
    expect(merged.perFileStats).toEqual([
      { fileName: "Tuan1.xlsx", parsedRows: 4, addedRows: 4, skippedDuplicates: 0 },
      { fileName: "Tuan2.xlsx", parsedRows: 3, addedRows: 1, skippedDuplicates: 2 },
    ]);
  });

  it("filters supported spreadsheet files and builds readable merged session filenames", () => {
    const filtered = filterSupportedSpreadsheetFiles([
      { name: "Thang1.xlsx" },
      { name: "Thang2.CSV" },
      { name: "notes.pdf" },
      { name: "image.png" },
    ]);
    expect(filtered.supported.map((f) => f.name)).toEqual([
      "Thang1.xlsx",
      "Thang2.CSV",
    ]);
    expect(filtered.unsupportedNames).toEqual(["notes.pdf", "image.png"]);

    expect(
      buildMergedSessionFileName(["Thang01.xlsx", "Thang02.xlsx", "Thang03.xlsx"], "shopee")
    ).toBe("Gộp 3 file Shopee (Thang01 +2)");
  });
});

describe("Auto Shop Suggestion from Filename (for Batch Queue)", () => {
  const shops: ShopRecord[] = [
    {
      id: "s1",
      userId: "u1",
      name: "LeDatQuy1",
      platform: "shopee",
      customColumnMap: {},
      createdAt: "2026-12-15T00:00:00Z",
    },
    {
      id: "s15",
      userId: "u1",
      name: "LeDatQuy15",
      platform: "tiktok",
      customColumnMap: {},
      createdAt: "2026-12-15T00:00:00Z",
    },
    {
      id: "s-fashion-sp",
      userId: "u1",
      name: "Thời Trang Minh Anh",
      platform: "shopee",
      customColumnMap: {},
      createdAt: "2026-12-15T00:00:00Z",
    },
    {
      id: "s-fashion-tt",
      userId: "u1",
      name: "Thời Trang Minh Anh",
      platform: "tiktok",
      customColumnMap: {},
      createdAt: "2026-12-15T00:00:00Z",
    },
  ];

  it("avoids numeric prefix false positives (LeDatQuy15 matches LeDatQuy15, NOT LeDatQuy1)", () => {
    const match = suggestShopForFileName(
      "BaoCao_LeDatQuy15_Thang12.xlsx",
      "tiktok",
      shops
    );
    expect(match?.id).toBe("s15");
  });

  it("matches Vietnamese shop names accent-insensitively and prefers detected platform", () => {
    const shopeeMatch = suggestShopForFileName(
      "DoanhThu_Thoi_Trang_Minh_Anh_T11.xlsx",
      "shopee",
      shops
    );
    expect(shopeeMatch?.id).toBe("s-fashion-sp");

    const tiktokMatch = suggestShopForFileName(
      "Settlement_Thoi_Trang_Minh_Anh_T11.xlsx",
      "tiktok",
      shops
    );
    expect(tiktokMatch?.id).toBe("s-fashion-tt");
  });

  it("returns null when filename has no recognizable match to any shop", () => {
    const none = suggestShopForFileName("Income_2026_11.xlsx", "shopee", shops);
    expect(none).toBeNull();
  });

  it("infers platform keywords accurately from filenames", () => {
    expect(inferPlatformFromFileName("T10_LeDatQuy1_Shopee.xlsx", "tiktok")).toBe("shopee");
    expect(inferPlatformFromFileName("T10_LeDatQuy8_TikTok.xlsx", "shopee")).toBe("tiktok");
    expect(inferPlatformFromFileName("BaoCao_Thang10.xlsx", "tiktok")).toBe("tiktok");
  });

  it("matches all 15 sequential numbered shops (LeDatQuy1..15) cleanly without collisions", () => {
    const fifteenShops: ShopRecord[] = Array.from({ length: 15 }, (_, i) => {
      const n = i + 1;
      return {
        id: `shop-${n}`,
        userId: "u1",
        name: `LeDatQuy${n}`,
        platform: n <= 7 ? "shopee" : "tiktok",
        customColumnMap: {},
        createdAt: "2026-12-15T00:00:00Z",
      };
    });

    for (let n = 1; n <= 15; n++) {
      const plat = n <= 7 ? "shopee" : "tiktok";
      const suffix = plat === "shopee" ? "Shopee" : "TikTok";
      const fileName = `T10_LeDatQuy${n}_${suffix}.xlsx`;
      const matched = suggestShopForFileName(fileName, plat, fifteenShops);
      expect(matched?.id).toBe(`shop-${n}`);
    }
  });
});

describe("Batch Runner End-to-End (Inspect, Reconcile & Isolate Faulty Files)", () => {
  beforeEach(() => {
    invalidateAllClientCaches();
  });

  function makeFakeFile(bytes: Uint8Array, name: string): File {
    return {
      name,
      size: bytes.byteLength,
      lastModified: Date.now(),
      arrayBuffer: async () =>
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength
        ),
    } as unknown as File;
  }

  it("auto-detects Shopee vs TikTok workbooks, suggests matching shops, saves valid files, and isolates invalid ones", async () => {
    const shopeeShop = await createShop("LeDatQuy7", "shopee");
    const tiktokShop = await createShop("LeDatQuy15", "tiktok");
    const allShops = [shopeeShop, tiktokShop];

    const shopeeFile = makeFakeFile(
      generateShopeeSampleWorkbookBytes(true),
      "DoanhThu_LeDatQuy7_T11.xlsx"
    );
    const tiktokFile = makeFakeFile(
      generateTikTokSampleWorkbookBytes(true),
      "Settlement_LeDatQuy15_T11.xlsx"
    );

    const shopeeInfo = await inspectBatchFile(shopeeFile, allShops, "tiktok");
    expect(shopeeInfo.detectedPlatform).toBe("shopee");
    expect(shopeeInfo.suggestedShopId).toBe(shopeeShop.id);
    expect(shopeeInfo.autoMatchedShop).toBe(true);
    expect((shopeeInfo.rowCount ?? 0) > 0).toBe(true);

    const tiktokInfo = await inspectBatchFile(tiktokFile, allShops, "shopee");
    expect(tiktokInfo.detectedPlatform).toBe("tiktok");
    expect(tiktokInfo.suggestedShopId).toBe(tiktokShop.id);
    expect(tiktokInfo.autoMatchedShop).toBe(true);

    // Run valid Shopee batch item -> reconciles & saves session attached to LeDatQuy7
    const validItem: BatchQueueItem = {
      id: "batch-1",
      file: shopeeFile,
      detectedPlatform: "shopee",
      platform: "shopee",
      shopId: shopeeShop.id,
      autoMatchedShop: true,
      rowCount: shopeeInfo.rowCount,
      status: "pending",
    };

    const okOutcome = await processSingleBatchItem({
      item: validItem,
      shops: allShops,
      guestRowLimit: null,
    });
    expect(okOutcome.ok).toBe(true);
    if (okOutcome.ok) {
      expect(okOutcome.summary.totalOrders).toBeGreaterThan(0);
      const cachedSession = peekCachedSessions()?.find(
        (s) => s.id === okOutcome.savedSessionId
      );
      expect(cachedSession?.shopId).toBe(shopeeShop.id);
      expect(cachedSession?.shopName).toBe("LeDatQuy7");
      await deleteAuditSession(okOutcome.savedSessionId);
    }

    // Run an invalid CSV missing required columns -> returns ok: false without throwing
    const badCsvBytes = new TextEncoder().encode("ColA,ColB\nfoo,bar\n");
    const badItem: BatchQueueItem = {
      id: "batch-bad",
      file: makeFakeFile(badCsvBytes, "Sai_Dinh_Dang.csv"),
      detectedPlatform: "shopee",
      platform: "shopee",
      shopId: shopeeShop.id,
      autoMatchedShop: false,
      rowCount: 1,
      status: "pending",
    };

    const failOutcome = await processSingleBatchItem({
      item: badItem,
      shops: allShops,
      guestRowLimit: null,
    });
    expect(failOutcome.ok).toBe(false);
    if (!failOutcome.ok) {
      expect(failOutcome.error).toContain("Thiếu cột bắt buộc");
    }

    await deleteShop(shopeeShop.id);
    await deleteShop(tiktokShop.id);
  });

  it("auto-corrects platform when user drops a Shopee file while TikTok toggle is active (and vice versa)", () => {
    const shopeeBytes = generateShopeeSampleWorkbookBytes(false);
    const shopeeParsedWhileOnTikTok = parseExcelWorkbook(
      shopeeBytes,
      "T10_LeDatQuy1_Shopee.xlsx",
      "tiktok"
    );
    expect(shopeeParsedWhileOnTikTok.detectedPlatform).toBe("shopee");
    expect(shopeeParsedWhileOnTikTok.suggestedMapping.netPayout).toBe(
      "Tổng số tiền đã thanh toán"
    );

    const tiktokBytes = generateTikTokSampleWorkbookBytes(false);
    const tiktokParsedWhileOnShopee = parseExcelWorkbook(
      tiktokBytes,
      "T10_LeDatQuy15_TikTok.xlsx",
      "shopee"
    );
    expect(tiktokParsedWhileOnShopee.detectedPlatform).toBe("tiktok");
    expect(tiktokParsedWhileOnShopee.suggestedMapping.netPayout).toBe(
      "Total settlement amount"
    );
  });

  it("inspects 6 consecutive odd/even batch files sequentially and auto-matches every shop", async () => {
    const createdShops: ShopRecord[] = [];
    for (let n = 1; n <= 6; n++) {
      createdShops.push(await createShop(`LeDatQuy${n}`, n <= 3 ? "shopee" : "tiktok"));
    }

    const shopeeBytes = generateShopeeSampleWorkbookBytes(false);
    const tiktokBytes = generateTikTokSampleWorkbookBytes(false);
    const results = [];
    for (let n = 1; n <= 6; n++) {
      const isShopee = n <= 3;
      const fakeFile = makeFakeFile(
        isShopee ? shopeeBytes : tiktokBytes,
        `T10_LeDatQuy${n}_${isShopee ? "Shopee" : "TikTok"}.xlsx`
      );
      results.push(await inspectBatchFile(fakeFile, createdShops, "shopee"));
    }

    for (let n = 1; n <= 6; n++) {
      const info = results[n - 1];
      expect(info.detectedPlatform).toBe(n <= 3 ? "shopee" : "tiktok");
      expect(info.suggestedShopId).toBe(createdShops[n - 1].id);
      expect(info.autoMatchedShop).toBe(true);
      expect((info.rowCount ?? 0) > 0).toBe(true);
      await deleteShop(createdShops[n - 1].id);
    }
  });
});
