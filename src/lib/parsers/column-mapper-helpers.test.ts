import { describe, expect, it } from "vitest";
import {
  ADVANCED_MAPPER_FIELDS,
  applySavedShopColumnMap,
  CORE_OPTIONAL_MAPPER_FIELDS,
  extractColumnSampleValues,
  findDuplicateMappedColumns,
  getMapperSummary,
  REQUIRED_MAPPER_FIELDS,
  serializeShopColumnMap,
} from "@/lib/parsers/column-mapper-helpers";
import { FIELD_LABELS, type ColumnMapping } from "@/lib/reconcile/types";

function makeEmptyMapping(): ColumnMapping {
  return {
    orderId: null,
    skuCode: null,
    productName: null,
    quantity: null,
    orderDate: null,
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

    const summary = getMapperSummary(dupMap);
    expect(summary.isValid).toBe(true);
    expect(summary.matchedCount).toBe(5);
    expect(summary.duplicateColumnCount).toBe(1);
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
});
