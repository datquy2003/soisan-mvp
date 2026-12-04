import * as XLSX from "xlsx";
import type { Platform } from "@/lib/reconcile/types";

export const SAMPLE_SKU_COSTS: Record<string, number> = {
  "AO-POLO-DEN-L": 115000,
  "QUAN-KAKI-BE-32": 165000,
  "TUI-TOTE-CANVAS": 58000,
  "MU-LUOI-TRAI-NV": 45000,
  "SET-THE-THAO-NAM": 235000,
  // Intentionally omit "TAT-CO-NGAN-5DOI" to demonstrate MISSING_COGS rule
};

/**
 * Generates a realistic Shopee Vietnam Income Report (.xlsx)
 * complete with 5 metadata rows on top, Vietnamese column headers, negative fee conventions,
 * and realistic leakage scenarios (return fee leaks, shipping overcharges, voucher+affiliate losing orders).
 */
export function generateShopeeSampleWorkbookBytes(
  includeAdjustments = false
): Uint8Array {
  const metadataRows = [
    ["BÁO CÁO DOANH THU SHOPEE VIỆT NAM (MẪU GIẢ LẬP THỰC TẾ)"],
    ["Tên Shop:", "LocalBrand Fashion VN"],
    ["Kỳ quyết toán:", "01/11/2026 - 30/11/2026"],
    ["Đơn vị tiền tệ:", "VNĐ"],
    [],
  ];

  const headers = [
    "Mã đơn hàng",
    "Ngày đặt hàng",
    "Ngày hoàn thành thanh toán",
    "Loại giao dịch",
    "SKU phân loại hàng",
    "Tên sản phẩm",
    "Số lượng",
    "Giá sản phẩm",
    "Mã giảm giá của Shop",
    "Phí cố định",
    "Phí thanh toán",
    "Phí dịch vụ",
    "Phí hạ tầng",
    "Phí hoa hồng tiếp thị liên kết",
    "Chênh lệch phí vận chuyển",
    "Thuế sàn khấu trừ",
    "Tổng số tiền đã thanh toán",
  ];

  const rows: (string | number)[][] = [
    // Normal healthy orders
    ["261101ABC101", "2026-11-01", "2026-11-05", "Hoàn thành", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 1, 289000, -15000, -23120, -13500, -17340, -3000, -14450, 0, -4335, 198255],
    ["261102ABC102", "2026-11-02", "2026-11-06", "Hoàn thành", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 1, 379000, -20000, -30320, -17600, -22740, -3000, 0, 0, -5685, 279655],
    ["261103ABC103", "2026-11-03", "2026-11-07", "Hoàn thành", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 2, 578000, -30000, -46240, -26800, -34680, -3000, -28900, 0, -8670, 399710],
    // Losing order: Voucher + High Affiliate + High fees -> Net payout < COGS
    ["261104ABC104", "2026-11-04", "2026-11-08", "Hoàn thành", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 1, 349000, -40000, -27920, -15200, -24430, -3000, -52350, 0, -5235, 180865],
    ["261105ABC105", "2026-11-05", "2026-11-09", "Hoàn thành", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 1, 349000, -35000, -27920, -15400, -24430, -3000, -48860, 0, -5235, 189155],
    // CRITICAL: Return order where platform STILL charged fixed fee + service fee + return shipping!
    ["261106ABC106", "2026-11-06", "2026-11-12", "Trả hàng/Hoàn tiền", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 1, 379000, 0, -30320, 0, -15160, -3000, 0, -32000, 0, -80480],
    // CRITICAL: Return order with negative payout (return shipping charged to seller)
    ["261107ABC107", "2026-11-07", "2026-11-13", "Trả hàng/Hoàn tiền", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 1, 289000, 0, -23120, 0, 0, -3000, 0, -28500, 0, -54620],
    // Shipping overcharge (DIM weight mismatch)
    ["261108ABC108", "2026-11-08", "2026-11-14", "Hoàn thành", "TUI-TOTE-CANVAS", "Túi Tote Canvas Dày Cao Cấp", 1, 149000, -10000, -11920, -6800, -8940, -3000, 0, -24000, -2235, 82105],
    ["261109ABC109", "2026-11-09", "2026-11-15", "Hoàn thành", "TUI-TOTE-CANVAS", "Túi Tote Canvas Dày Cao Cấp", 2, 298000, -15000, -23840, -13800, -17880, -3000, -14900, -18500, -4470, 186610],
    // High fee ratio (>30%) + low margin
    ["261110ABC110", "2026-11-10", "2026-11-16", "Hoàn thành", "MU-LUOI-TRAI-NV", "Mũ Lưỡi Trai Thêu Nổi Navy", 1, 99000, -10000, -7920, -4400, -6930, -3000, -14850, 0, -1485, 50415],
    // Missing COGS SKU
    ["261111ABC111", "2026-11-11", "2026-11-17", "Hoàn thành", "TAT-CO-NGAN-5DOI", "Combo 5 Đôi Tất Cổ Ngắn Cotton", 1, 79000, 0, -6320, -3800, -4740, -3000, -7900, 0, -1185, 52055],
    ["261112ABC112", "2026-11-12", "2026-11-18", "Hoàn thành", "TAT-CO-NGAN-5DOI", "Combo 5 Đôi Tất Cổ Ngắn Cotton", 2, 158000, -5000, -12640, -7500, -9480, -3000, -15800, 0, -2370, 102210],
    // More normal + mixed orders
    ["261113ABC113", "2026-11-13", "2026-11-19", "Hoàn thành", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 2, 758000, -30000, -60640, -35600, -45480, -3000, -37900, 0, -11370, 534010],
    ["261114ABC114", "2026-11-14", "2026-11-20", "Hoàn thành", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 1, 289000, 0, -23120, -14100, -17340, -3000, 0, 0, -4335, 227105],
    ["261115ABC115", "2026-11-15", "2026-11-21", "Hoàn thành", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 1, 349000, -45000, -27920, -14900, -24430, -3000, -52350, -15000, -5235, 161165],
    ["261116ABC116", "2026-11-16", "2026-11-22", "Hoàn thành", "MU-LUOI-TRAI-NV", "Mũ Lưỡi Trai Thêu Nổi Navy", 2, 198000, -10000, -15840, -9200, -11880, -3000, 0, 0, -2970, 145110],
    ["261117ABC117", "2026-11-18", "2026-11-24", "Trả hàng/Hoàn tiền", "TUI-TOTE-CANVAS", "Túi Tote Canvas Dày Cao Cấp", 1, 149000, 0, -11920, 0, -8940, -3000, 0, -21000, 0, -44860],
    ["261118ABC118", "2026-11-19", "2026-11-25", "Hoàn thành", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 3, 867000, -40000, -69360, -40500, -52020, -3000, -43350, 0, -13005, 605765],
    ["261119ABC119", "2026-11-20", "2026-11-26", "Hoàn thành", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 1, 379000, -15000, -30320, -17800, -22740, -3000, -18950, -19500, -5685, 246005],
    ["261120ABC120", "2026-11-22", "2026-11-28", "Hoàn thành", "MU-LUOI-TRAI-NV", "Mũ Lưỡi Trai Thêu Nổi Navy", 1, 119000, 0, -9520, -5800, -7140, -3000, 0, 0, -1785, 91755],
  ];

  if (includeAdjustments) {
    rows.push(
      ["ADJ-SP-261125-01", "2026-11-25", "2026-11-26", "Đền bù thất lạc hàng hoàn", "QUAN-KAKI-BE-32", "Đền bù khiếu nại vận chuyển", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 65000],
      ["ADJ-SP-261127-02", "2026-11-27", "2026-11-28", "Điều chỉnh phạt giao hàng trễ", "CHUA-CO-SKU", "Khấu trừ điểm phạt vận hành", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, -35000]
    );
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([...metadataRows, headers, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, "Doanh thu");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

/**
 * Generates a realistic TikTok Shop Vietnam Settlement Report (.xlsx)
 */
export function generateTikTokSampleWorkbookBytes(
  includeAdjustments = false
): Uint8Array {
  const headers = [
    "Order/adjustment ID",
    "Order created time",
    "Order settled time",
    "Type",
    "Seller SKU",
    "Product Name",
    "Quantity",
    "Subtotal after seller discounts",
    "Seller discounts",
    "Platform commission fee",
    "Transaction fee",
    "SFP service fee",
    "Order processing fee",
    "Affiliate commission",
    "Shipping fee difference",
    "Tax withheld",
    "Total settlement amount",
  ];

  const rows: (string | number)[][] = [
    ["578901234001", "2026-11-02", "2026-11-08", "Order", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 1, 279000, -10000, -16740, -13950, -16740, -3000, -27900, 0, -4185, 196485],
    ["578901234002", "2026-11-03", "2026-11-09", "Order", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 1, 329000, -30000, -19740, -16450, -19740, -3000, -59220, 0, -4935, 205915],
    ["578901234003", "2026-11-04", "2026-11-10", "Order", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 1, 369000, -15000, -22140, -18450, -22140, -3000, -36900, 0, -5535, 260835],
    ["578901234004", "2026-11-06", "2026-11-13", "Refund", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 1, 369000, 0, -22140, 0, -14760, -3000, 0, -34000, 0, -73900],
    ["578901234005", "2026-11-07", "2026-11-14", "Order", "TUI-TOTE-CANVAS", "Túi Tote Canvas Dày Cao Cấp", 2, 278000, -20000, -16680, -13900, -16680, -3000, -41700, -22000, -4170, 159870],
    ["578901234006", "2026-11-09", "2026-11-15", "Order", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 1, 319000, -40000, -19140, -15950, -19140, -3000, -63800, -12000, -4785, 181185],
    ["578901234007", "2026-11-11", "2026-11-17", "Order", "MU-LUOI-TRAI-NV", "Mũ Lưỡi Trai Thêu Nổi Navy", 1, 109000, 0, -6540, -5450, -6540, -3000, -21800, 0, -1635, 64035],
    ["578901234008", "2026-11-12", "2026-11-18", "Order", "TAT-CO-NGAN-5DOI", "Combo 5 Đôi Tất Cổ Ngắn Cotton", 1, 89000, 0, -5340, -4450, -5340, -3000, -13350, 0, -1335, 56185],
    ["578901234009", "2026-11-14", "2026-11-20", "Refund", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 1, 279000, 0, -16740, 0, 0, -3000, 0, -29000, 0, -48740],
    ["578901234010", "2026-11-16", "2026-11-22", "Order", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 2, 558000, -20000, -33480, -27900, -33480, -3000, -55800, 0, -8370, 395970],
  ];

  if (includeAdjustments) {
    rows.push(
      ["ADJ-TT-261121-01", "2026-11-21", "2026-11-22", "Logistics reimbursement adjustment", "AO-POLO-DEN-L", "Đền bù hư hỏng vận chuyển", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 80000],
      ["ADJ-TT-261122-02", "2026-11-22", "2026-11-22", "Deduction adjustment", "CHUA-CO-SKU", "Phạt vi phạm SLA giao hàng", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, -25000]
    );
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, "Order details");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

export function downloadSampleExcel(platform: Platform): void {
  const bytes =
    platform === "shopee"
      ? generateShopeeSampleWorkbookBytes(true)
      : generateTikTokSampleWorkbookBytes(true);
  const blob = new Blob([bytes.slice().buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download =
    platform === "shopee"
      ? "Mau_DoanhThu_Shopee_VN.xlsx"
      : "Mau_Settlement_TikTokShop_VN.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Generates a 2-column SKU COGS sample Excel file (Mã SKU, Giá vốn) for testing COGS bulk import.
 */
export function generateSampleSkuCogsWorkbookBytes(): Uint8Array {
  const rows = [
    ["Mã SKU", "Giá vốn"],
    ["AO-POLO-DEN-L", 115000],
    ["QUAN-KAKI-BE-32", 165000],
    ["TUI-TOTE-CANVAS", 58000],
    ["MU-LUOI-TRAI-NV", 45000],
    ["SET-THE-THAO-NAM", 235000],
    ["TAT-CO-NGAN-5DOI", 32000],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 24 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, ws, "Gia_Von_SKU");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

export function downloadSampleSkuCogsExcel(): void {
  const bytes = generateSampleSkuCogsWorkbookBytes();
  const blob = new Blob([bytes.slice().buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Mau_Bang_Gia_Von_SKU.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Generates a realistic Order Report (.xlsx) matching the sample Settlement report
 * PLUS 2 normal pending unsettled orders AND 2 overdue (>15 days) held orders!
 */
export function generateSampleOrderReportBytes(platform: Platform): Uint8Array {
  if (platform === "shopee") {
    const headers = [
      "Mã đơn hàng",
      "Trạng thái Đơn hàng",
      "Ngày đặt hàng",
      "Thời gian hoàn thành đơn hàng",
      "SKU phân loại hàng",
      "Tên sản phẩm",
      "Tổng giá trị đơn hàng",
    ];
    const rows: (string | number)[][] = [
      // Already settled in Shopee Income sample
      ["261101ABC101", "Hoàn thành", "2026-11-01", "2026-11-04", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 289000],
      ["261102ABC102", "Hoàn thành", "2026-11-02", "2026-11-05", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 379000],
      ["261120ABC120", "Hoàn thành", "2026-11-22", "2026-11-27", "MU-LUOI-TRAI-NV", "Mũ Lưỡi Trai Thêu Nổi Navy", 119000],
      // OVERDUE HELD (>15 days since completed on 2026-11-02 / 2026-11-05 vs ref 2026-11-28, NOT in Income report!)
      ["261029GIAM901", "Hoàn thành", "2026-10-29", "2026-11-02", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 698000],
      ["261101GIAM902", "Hoàn thành", "2026-11-01", "2026-11-06", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 458000],
      // Normal Pending Unsettled (recently delivered / shipping within <= 15 days)
      ["261125CHO801", "Hoàn thành", "2026-11-23", "2026-11-26", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 289000],
      ["261127CHO802", "Đang giao", "2026-11-27", "", "TUI-TOTE-CANVAS", "Túi Tote Canvas Dày Cao Cấp", 149000],
      // Cancelled order (should be ignored cleanly)
      ["261115HUY701", "Đã hủy", "2026-11-15", "", "MU-LUOI-TRAI-NV", "Mũ Lưỡi Trai Thêu Nổi Navy", 99000],
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    XLSX.utils.book_append_sheet(wb, ws, "orders");
    return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  }

  const headers = [
    "Order ID",
    "Order Status",
    "Created Time",
    "Delivered Time",
    "Seller SKU",
    "Product Name",
    "Order Amount",
  ];
  const rows: (string | number)[][] = [
    ["578901234001", "Completed", "2026-11-02", "2026-11-06", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 279000],
    ["578901234010", "Completed", "2026-11-16", "2026-11-21", "AO-POLO-DEN-L", "Áo Polo Nam Cotton Đen L", 558000],
    // OVERDUE HELD (>15 days delivered, still missing from Settlement!)
    ["578900099901", "Delivered", "2026-10-28", "2026-11-01", "SET-THE-THAO-NAM", "Set Thể Thao Nam Thu Đông", 658000],
    // Normal Pending Unsettled
    ["578909988802", "In Transit", "2026-11-21", "", "QUAN-KAKI-BE-32", "Quần Kaki Nam Dáng Suông Be 32", 369000],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, "OrderList");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

export function downloadSampleOrderReportExcel(platform: Platform): void {
  const bytes = generateSampleOrderReportBytes(platform);
  const blob = new Blob([bytes.slice().buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download =
    platform === "shopee"
      ? "Mau_DanhSach_DonHang_Shopee_VN.xlsx"
      : "Mau_OrderList_TikTokShop_VN.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}
