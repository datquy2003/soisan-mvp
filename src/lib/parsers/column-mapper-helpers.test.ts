import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  indexToExcelColumnLetter,
  parseExcelWorkbook,
} from "@/lib/parsers/common";
import {
  ADVANCED_MAPPER_FIELDS,
  applySavedShopColumnMap,
  CORE_OPTIONAL_MAPPER_FIELDS,
  countTranslatedEnglishHeaders,
  extractColumnSampleValues,
  findDuplicateMappedColumns,
  formatExcelHeaderOptionLabel,
  getMapperSummary,
  getVietnameseHeaderHint,
  looksLikeOrderListReport,
  REQUIRED_MAPPER_FIELDS,
  serializeShopColumnMap,
} from "@/lib/parsers/column-mapper-helpers";
import {
  generateSampleOrderReportBytes,
  generateShopeeSampleWorkbookBytes,
  generateTikTokSampleWorkbookBytes,
} from "@/lib/samples/generator";
import { FIELD_LABELS, type ColumnMapping } from "@/lib/reconcile/types";

function makeEmptyMapping(): ColumnMapping {
  return {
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
    platformFeeFixed: null,
    platformFeePayment: null,
    platformFeeService: null,
    platformFeeInfra: null,
    affiliateFee: null,
    shippingDiff: null,
    sellerCoinCashback: null,
    returnFee: null,
    platformSubsidy: null,
    taxWithheld: null,
    netPayout: null,
  };
}

describe("Column Mapper Helpers", () => {
  it("partitions every CanonicalField cleanly across required, core optional, and advanced groups without gaps or overlaps", () => {
    const allGrouped = [
      ...REQUIRED_MAPPER_FIELDS,
      ...CORE_OPTIONAL_MAPPER_FIELDS,
      ...ADVANCED_MAPPER_FIELDS,
    ];
    const allCanonical = Object.keys(FIELD_LABELS);
    expect(allGrouped).toHaveLength(allCanonical.length);
    expect(new Set(allGrouped).size).toBe(allCanonical.length);
  });

  it("extracts up to 2 unique non-empty sample values per column and truncates long values cleanly", () => {
    const rows = [
      { "Mã đơn": "", "Tên SP": "Áo Polo Nam Cotton Cao Cấp Siêu Mát Mùa Hè", "Trống": null },
      { "Mã đơn": "261101ABC101", "Tên SP": "Quần Kaki", "Trống": "" },
      { "Mã đơn": "261101ABC101", "Tên SP": "Mũ Lưỡi Trai", "Trống": undefined },
      { "Mã đơn": "261102ABC102", "Tên SP": "Túi Tote", "Trống": "   " },
    ];

    const samples = extractColumnSampleValues(
      rows,
      ["Mã đơn", "Tên SP", "Trống"],
      2
    );

    expect(samples["Mã đơn"]).toEqual(["261101ABC101", "261102ABC102"]);
    expect(samples["Tên SP"]).toHaveLength(2);
    expect(samples["Tên SP"][0].endsWith("…")).toBe(true);
    expect(samples["Tên SP"][0].length).toBe(28);
    expect(samples["Tên SP"][1]).toBe("Quần Kaki");
    expect(samples["Trống"]).toEqual([]);
  });

  it("detects duplicate mapped columns and validates required fields accurately", () => {
    const invalidMap = makeEmptyMapping();
    invalidMap.orderId = "Order ID";
    const invalidSummary = getMapperSummary(invalidMap);
    expect(invalidSummary.hasRequiredFields).toBe(false);
    expect(invalidSummary.hasDuplicates).toBe(false);
    expect(invalidSummary.isValid).toBe(false);
    expect(invalidSummary.missingRequiredFields).toEqual(["gmv", "netPayout"]);
    expect(invalidSummary.requiredMatchedCount).toBe(1);

    const dupMap = makeEmptyMapping();
    dupMap.orderId = "Mã đơn";
    dupMap.gmv = "Doanh thu";
    dupMap.netPayout = "Thực nhận";
    dupMap.platformFeeFixed = "Phí sàn";
    dupMap.platformFeeService = "Phí sàn";

    const dups = findDuplicateMappedColumns(dupMap);
    expect(dups["Phí sàn"]).toEqual(["platformFeeFixed", "platformFeeService"]);
    expect(Object.keys(dups)).toEqual(["Phí sàn"]);

    // Duplicate column MUST strictly invalidate summary so user cannot apply double-counted columns!
    const summary = getMapperSummary(dupMap);
    expect(summary.hasRequiredFields).toBe(true);
    expect(summary.hasDuplicates).toBe(true);
    expect(summary.isValid).toBe(false);
    expect(summary.matchedCount).toBe(5);
    expect(summary.duplicateColumnCount).toBe(1);

    // Resolving the duplicate immediately makes summary valid
    dupMap.platformFeeService = null;
    const cleanSummary = getMapperSummary(dupMap);
    expect(cleanSummary.hasRequiredFields).toBe(true);
    expect(cleanSummary.hasDuplicates).toBe(false);
    expect(cleanSummary.isValid).toBe(true);
    expect(cleanSummary.duplicateColumnCount).toBe(0);
  });

  it("applies saved shop custom column map ONLY for headers present in the uploaded sheet", () => {
    const suggested = makeEmptyMapping();
    suggested.orderId = "Order ID";
    suggested.gmv = "Price";
    suggested.netPayout = "Payout";

    const savedCustom: Partial<ColumnMapping> = {
      orderId: "Ma_Don_Sapo",
      gmv: "Tong_Tien_Hang",
      platformFeeFixed: "Phi_Khong_Ton_Tai_Trong_File_Moi",
    };

    const headers = ["Ma_Don_Sapo", "Tong_Tien_Hang", "Payout", "Other"];
    const { mapping, appliedCount } = applySavedShopColumnMap(
      suggested,
      savedCustom,
      headers
    );

    expect(appliedCount).toBe(2);
    expect(mapping.orderId).toBe("Ma_Don_Sapo");
    expect(mapping.gmv).toBe("Tong_Tien_Hang");
    expect(mapping.netPayout).toBe("Payout");
    // Missing header in new file MUST NOT corrupt mapping!
    expect(mapping.platformFeeFixed).toBeNull();

    // Serialization strips null entries cleanly
    expect(serializeShopColumnMap(mapping)).toEqual({
      orderId: "Ma_Don_Sapo",
      gmv: "Tong_Tien_Hang",
      netPayout: "Payout",
    });
  });

  it("names empty Excel header cells using Vietnamese Excel column letters instead of Column_N", () => {
    expect(indexToExcelColumnLetter(0)).toBe("A");
    expect(indexToExcelColumnLetter(1)).toBe("B");
    expect(indexToExcelColumnLetter(25)).toBe("Z");
    expect(indexToExcelColumnLetter(26)).toBe("AA");

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Mã đơn hàng", "", "Giá sản phẩm", "Tổng tiền đã thanh toán"],
      ["ORD001", "Ghi chú thêm", 200000, 165000],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Orders");
    const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const preview = parseExcelWorkbook(new Uint8Array(bytes), "orders.xlsx", "shopee");
    expect(preview.headers).toEqual([
      "Mã đơn hàng",
      "Cột B (trống tiêu đề)",
      "Giá sản phẩm",
      "Tổng tiền đã thanh toán",
    ]);
  });

  it("maps 'Thời gian hoàn thành đơn hàng' & 'Delivered Time' cleanly to completedDate and flags Order List reports", () => {
    const shopeeOrderBytes = generateSampleOrderReportBytes("shopee");
    const shopeeOrderPreview = parseExcelWorkbook(
      shopeeOrderBytes,
      "Mau_DanhSach_DonHang_Shopee_VN.xlsx",
      "shopee"
    );
    expect(shopeeOrderPreview.suggestedMapping.completedDate).toBe(
      "Thời gian hoàn thành đơn hàng"
    );
    expect(shopeeOrderPreview.suggestedMapping.settlementDate).toBeNull();
    expect(shopeeOrderPreview.suggestedMapping.netPayout).toBeNull();
    expect(looksLikeOrderListReport(shopeeOrderPreview.suggestedMapping)).toBe(
      true
    );

    const tiktokOrderBytes = generateSampleOrderReportBytes("tiktok");
    const tiktokOrderPreview = parseExcelWorkbook(
      tiktokOrderBytes,
      "Mau_OrderList_TikTokShop_VN.xlsx",
      "tiktok"
    );
    expect(tiktokOrderPreview.suggestedMapping.completedDate).toBe(
      "Delivered Time"
    );
    expect(tiktokOrderPreview.suggestedMapping.settlementDate).toBeNull();
    expect(looksLikeOrderListReport(tiktokOrderPreview.suggestedMapping)).toBe(
      true
    );

    // Real Income/Settlement reports MUST map settlementDate properly and NOT trigger looksLikeOrderListReport
    const shopeeIncomePreview = parseExcelWorkbook(
      generateShopeeSampleWorkbookBytes(false),
      "DoanhThu_Shopee.xlsx",
      "shopee"
    );
    expect(shopeeIncomePreview.suggestedMapping.settlementDate).toBe(
      "Ngày hoàn thành thanh toán"
    );
    expect(shopeeIncomePreview.suggestedMapping.completedDate).toBeNull();
    expect(looksLikeOrderListReport(shopeeIncomePreview.suggestedMapping)).toBe(
      false
    );

    const tiktokSettlementPreview = parseExcelWorkbook(
      generateTikTokSampleWorkbookBytes(false),
      "Settlement_TikTok.xlsx",
      "tiktok"
    );
    expect(tiktokSettlementPreview.suggestedMapping.settlementDate).toBe(
      "Order settled time"
    );
    expect(tiktokSettlementPreview.suggestedMapping.completedDate).toBeNull();
    expect(
      looksLikeOrderListReport(tiktokSettlementPreview.suggestedMapping)
    ).toBe(false);
  });

  it("annotates English TikTok Shop headers with Vietnamese labels while keeping Vietnamese Shopee headers verbatim", () => {
    // English TikTok headers get crisp Vietnamese prefix + original column name in parentheses
    expect(formatExcelHeaderOptionLabel("Order/adjustment ID")).toBe(
      "Mã đơn hàng / Điều chỉnh (Order/adjustment ID)"
    );
    expect(formatExcelHeaderOptionLabel("Subtotal after seller discounts")).toBe(
      "Doanh thu sau giảm giá Shop (Subtotal after seller discounts)"
    );
    expect(formatExcelHeaderOptionLabel("Total settlement amount")).toBe(
      "Tổng tiền thực nhận về ví (Total settlement amount)"
    );
    expect(formatExcelHeaderOptionLabel("Platform commission fee (2)")).toBe(
      "Phí hoa hồng sàn (Platform commission fee (2))"
    );

    // Vietnamese Shopee headers stay untouched (no redundant parentheses)
    expect(getVietnameseHeaderHint("Mã đơn hàng")).toBeNull();
    expect(formatExcelHeaderOptionLabel("Mã đơn hàng")).toBe("Mã đơn hàng");
    expect(formatExcelHeaderOptionLabel("Tổng số tiền đã thanh toán")).toBe(
      "Tổng số tiền đã thanh toán"
    );

    // Every single header in the built-in TikTok sample workbook is translated cleanly
    const tiktokPreview = parseExcelWorkbook(
      generateTikTokSampleWorkbookBytes(false),
      "Mau_Settlement_TikTokShop_VN.xlsx",
      "tiktok"
    );
    expect(countTranslatedEnglishHeaders(tiktokPreview.headers)).toBe(
      tiktokPreview.headers.length
    );

    // Built-in Vietnamese Shopee sample workbook triggers 0 English translation banner
    const shopeePreview = parseExcelWorkbook(
      generateShopeeSampleWorkbookBytes(false),
      "Mau_DoanhThu_Shopee_VN.xlsx",
      "shopee"
    );
    expect(countTranslatedEnglishHeaders(shopeePreview.headers)).toBe(0);
  });

  it("maps generic 'Phi van chuyen' safely to shippingDiff (never returnFee) and ignores buyer-paid shipping columns (QA3-03)", () => {
    const csv = [
      "Ma don hang,Ma SKU,Gia san pham,Phi van chuyen,Tong so tien da thanh toan",
      "SP001,SKU-A,200000,-15000,170000",
    ].join("\n");
    const csvPreview = parseExcelWorkbook(
      new TextEncoder().encode(csv),
      "test_valid_10_orders.csv",
      "shopee"
    );
    expect(csvPreview.suggestedMapping.shippingDiff).toBe("Phi van chuyen");
    expect(csvPreview.suggestedMapping.returnFee).toBeNull();

    // Buyer-paid shipping column must NEVER be misclassified as seller shipping loss or return fee
    const wbBuyer = XLSX.utils.book_new();
    const wsBuyer = XLSX.utils.aoa_to_sheet([
      [
        "Mã đơn hàng",
        "Giá sản phẩm",
        "Phí vận chuyển người mua trả",
        "Phí vận chuyển hoàn hàng",
        "Tổng số tiền đã thanh toán",
      ],
      ["SP002", 200000, 30000, -12000, 178000],
    ]);
    XLSX.utils.book_append_sheet(wbBuyer, wsBuyer, "Doanh thu");
    const buyerBytes = XLSX.write(wbBuyer, {
      type: "array",
      bookType: "xlsx",
    }) as ArrayBuffer;
    const buyerPreview = parseExcelWorkbook(
      new Uint8Array(buyerBytes),
      "shopee_buyer_ship.xlsx",
      "shopee"
    );
    expect(buyerPreview.suggestedMapping.shippingDiff).toBeNull();
    expect(buyerPreview.suggestedMapping.returnFee).toBe(
      "Phí vận chuyển hoàn hàng"
    );
  });
});
