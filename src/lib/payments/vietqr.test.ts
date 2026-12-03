import { describe, expect, it } from "vitest";
import {
  buildVietQrImageUrl,
  extractPaymentRefFromTransferContent,
  generatePaymentRef,
  verifySepayAuthHeader,
} from "@/lib/payments/vietqr";

describe("VietQR & SePay Payment Helpers", () => {
  it("generates valid uppercase bank-safe payment references", () => {
    const proRef = generatePaymentRef("pro");
    const agRef = generatePaymentRef("agency");

    expect(proRef).toMatch(/^SOISANPRO[A-Z0-9]{6}$/);
    expect(agRef).toMatch(/^SOISANAG[A-Z0-9]{6}$/);
  });

  it("extracts payment reference cleanly from noisy Vietnamese bank transfer strings", () => {
    expect(
      extractPaymentRefFromTransferContent(
        "MBVCB.8472910.SOISANPRO7K9M2A.CT tu 0123456789 NGUYEN VAN A"
      )
    ).toBe("SOISANPRO7K9M2A");

    expect(
      extractPaymentRefFromTransferContent("chuyen khoan soisanag9x2p4k goi agency")
    ).toBe("SOISANAG9X2P4K");

    expect(extractPaymentRefFromTransferContent("chuyen tien an trua")).toBeNull();
  });

  it("builds valid VietQR compact image URL", () => {
    const url = buildVietQrImageUrl({
      amountVnd: 299000,
      paymentRef: "SOISANPRO7K9M2A",
      config: {
        bankCode: "MB",
        accountNo: "0987654321",
        accountName: "NGUYEN VAN A",
      },
    });
    expect(url).toContain("https://img.vietqr.io/image/MB-0987654321-compact2.png");
    expect(url).toContain("amount=299000");
    expect(url).toContain("addInfo=SOISANPRO7K9M2A");
  });

  it("verifies SePay webhook Authorization header strictly", () => {
    expect(verifySepayAuthHeader("Apikey super-secret-123", "super-secret-123")).toBe(true);
    expect(verifySepayAuthHeader("Bearer super-secret-123", "super-secret-123")).toBe(true);
    expect(verifySepayAuthHeader("Apikey wrong-secret", "super-secret-123")).toBe(false);
    expect(verifySepayAuthHeader(null, "super-secret-123")).toBe(false);
    expect(verifySepayAuthHeader("Apikey super-secret-123", undefined)).toBe(false);
  });
});
