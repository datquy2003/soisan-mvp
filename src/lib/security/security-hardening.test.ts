import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
} from "@/lib/security/headers";
import {
  BAN_CHECK_TTL_MS,
  signBanCheckToken,
  verifyBanCheckToken,
} from "@/lib/security/ban-cookie";
import {
  isValidUuid,
  resolveTrustedAppOrigin,
  sanitizeNextPath,
  toSafeExternalHttpUrl,
} from "@/lib/security/url-safety";
import { sanitizeExcelText } from "@/lib/security/excel-safety";
import {
  generatePaymentRef,
  matchesConfiguredBankAccount,
} from "@/lib/payments/vietqr";
import { buildAccountantWorkbook } from "@/lib/export/accountant-xlsx";
import { buildBulkClaimRows } from "@/lib/reconcile/bulk-claim";
import { reconcileOrders } from "@/lib/reconcile/engine";
import type { NormalizedOrder } from "@/lib/reconcile/types";

describe("HTTP Security Headers & CSP", () => {
  it("emits strict production headers including HSTS and CSP without unsafe-eval", () => {
    const headers = buildSecurityHeaders({
      isProd: true,
      supabaseUrl: "https://myproj.supabase.co",
    });
    const map = new Map(headers.map((h) => [h.key, h.value]));

    expect(map.get("X-Frame-Options")).toBe("DENY");
    expect(map.get("X-Content-Type-Options")).toBe("nosniff");
    expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("Strict-Transport-Security")).toContain("max-age=31536000");
    expect(map.get("Permissions-Policy")).toContain("camera=()");

    const csp = map.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("https://myproj.supabase.co");
    expect(csp).toContain("wss://myproj.supabase.co");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("omits HSTS and upgrade-insecure-requests in development so localhost works", () => {
    const headers = buildSecurityHeaders({ isProd: false });
    const keys = headers.map((h) => h.key);
    expect(keys).not.toContain("Strict-Transport-Security");

    const csp = buildContentSecurityPolicy({ isProd: false });
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(csp).toContain("'unsafe-eval'");
  });
});

describe("Signed Middleware Ban-Check Cookie (HMAC-SHA256)", () => {
  const secret = "super-secret-server-signing-key-32chars";
  const uid = "11111111-2222-4333-8444-555555555555";
  const now = 1_800_000_000_000;

  it("verifies a valid fresh HMAC-signed token", async () => {
    const token = await signBanCheckToken(uid, now - 10_000, secret);
    const ok = await verifyBanCheckToken({
      token,
      expectedUserId: uid,
      nowMs: now,
      secret,
    });
    expect(ok).toBe(true);
  });

  it("rejects unsigned legacy tokens, tampered signatures, wrong users, expired, and future timestamps", async () => {
    // Unsigned legacy format
    expect(
      await verifyBanCheckToken({
        token: `${uid}:${now + 999_999_999}`,
        expectedUserId: uid,
        nowMs: now,
        secret,
      })
    ).toBe(false);

    // Future timestamp even if signed
    const futureToken = await signBanCheckToken(uid, now + 60_000, secret);
    expect(
      await verifyBanCheckToken({
        token: futureToken,
        expectedUserId: uid,
        nowMs: now,
        secret,
      })
    ).toBe(false);

    // Expired token
    const expiredToken = await signBanCheckToken(
      uid,
      now - BAN_CHECK_TTL_MS - 1,
      secret
    );
    expect(
      await verifyBanCheckToken({
        token: expiredToken,
        expectedUserId: uid,
        nowMs: now,
        secret,
      })
    ).toBe(false);

    // Wrong user ID
    const validToken = await signBanCheckToken(uid, now - 5_000, secret);
    expect(
      await verifyBanCheckToken({
        token: validToken,
        expectedUserId: "99999999-2222-4333-8444-555555555555",
        nowMs: now,
        secret,
      })
    ).toBe(false);

    // Tampered signature byte
    const lastChar = validToken.slice(-1) === "a" ? "b" : "a";
    const tampered = validToken.slice(0, -1) + lastChar;
    expect(
      await verifyBanCheckToken({
        token: tampered,
        expectedUserId: uid,
        nowMs: now,
        secret,
      })
    ).toBe(false);

    // Missing server secret disables cache safely
    expect(
      await verifyBanCheckToken({
        token: validToken,
        expectedUserId: uid,
        nowMs: now,
        secret: null,
      })
    ).toBe(false);
  });
});

describe("URL, Redirect, Origin & UUID Safety", () => {
  it("blocks open-redirect payloads in sanitizeNextPath", () => {
    expect(sanitizeNextPath("/reset-password")).toBe("/reset-password");
    expect(sanitizeNextPath("/dashboard?tab=shops")).toBe("/dashboard?tab=shops");
    expect(sanitizeNextPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/dashboard");
    expect(sanitizeNextPath("https://evil.com/phish")).toBe("/dashboard");
    expect(sanitizeNextPath("/ok\r\nX-Injected: 1")).toBe("/dashboard");
    expect(sanitizeNextPath(null)).toBe("/dashboard");
  });

  it("resolves trusted server origin without trusting client input", () => {
    expect(
      resolveTrustedAppOrigin(
        "https://soisan-mvp.vercel.app/api/auth/forgot-password",
        "https://soisan.vn/custom"
      )
    ).toBe("https://soisan.vn");

    expect(
      resolveTrustedAppOrigin(
        "https://soisan-mvp.vercel.app/api/auth/forgot-password",
        ""
      )
    ).toBe("https://soisan-mvp.vercel.app");

    expect(
      resolveTrustedAppOrigin(
        "https://soisan-mvp.vercel.app/api/auth/forgot-password",
        "not-a-valid-url"
      )
    ).toBe("https://soisan-mvp.vercel.app");
  });

  it("blocks javascript:, data:, and malformed external href URLs", () => {
    expect(toSafeExternalHttpUrl("https://shopee.vn/my_shop")).toBe(
      "https://shopee.vn/my_shop"
    );
    expect(toSafeExternalHttpUrl("javascript:alert(document.cookie)")).toBe("");
    expect(toSafeExternalHttpUrl("data:text/html,<script>alert(1)</script>")).toBe("");
    expect(toSafeExternalHttpUrl("vbscript:msgbox(1)")).toBe("");
    expect(toSafeExternalHttpUrl("http://localhost:3000")).toBe("");
  });

  it("validates strict RFC 4122 UUIDs", () => {
    expect(isValidUuid("11111111-2222-4333-8444-555555555555")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid("' OR 1=1 --")).toBe(false);
    expect(isValidUuid("")).toBe(false);
  });
});

describe("Excel Formula Injection Neutralization (CWE-1236)", () => {
  it("neutralizes dangerous formula prefixes while preserving safe Vietnamese text", () => {
    expect(sanitizeExcelText("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeExcelText("+HYPERLINK(\"https://evil.com\")")).toBe(
      "'+HYPERLINK(\"https://evil.com\")"
    );
    expect(sanitizeExcelText("-2+3")).toBe("'-2+3");
    expect(sanitizeExcelText("@SUM(1+1)")).toBe("'@SUM(1+1)");
    expect(sanitizeExcelText("\t=1+1")).toBe("'\t=1+1");

    expect(sanitizeExcelText("Áo thun Cotton 250gsm - Đen L")).toBe(
      "Áo thun Cotton 250gsm - Đen L"
    );
    expect(sanitizeExcelText("261201ORD001")).toBe("261201ORD001");
    expect(sanitizeExcelText(null)).toBe("");
  });

  it("sanitizes untrusted strings inside exported Accountant & Bulk Claim Excel workbooks", () => {
    const orders: NormalizedOrder[] = [
      {
        orderId: "=HYPERLINK(\"https://evil.com\",\"CLICK\")",
        orderDate: "2026-12-01",
        settlementDate: "2026-12-05",
        skuCode: "+SKU01",
        productName: "=CMD|' /C calc'!A0",
        quantity: 1,
        rawStatus: "Hoàn thành",
        orderStatus: "completed",
        gmv: 200_000,
        sellerVoucher: 0,
        platformFeeFixed: 10_000,
        platformFeePayment: 4_000,
        platformFeeService: 6_000,
        platformFeeInfra: 3_000,
        affiliateFee: 0,
        shippingDiff: -15_000,
        taxWithheld: 3_000,
        netPayout: 100_000, // Deliberate mismatch to trigger Red Flag
      },
    ];

    const result = reconcileOrders(orders, { platform: "shopee" });
    const wb = buildAccountantWorkbook(result, "=EVIL_BRAND()");
    const skuRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets["Hieu_Qua_SKU"]
    );
    expect(skuRows[0]["Mã SKU"]).toBe("'+SKU01");
    expect(skuRows[0]["Tên sản phẩm"]).toBe("'=CMD|' /C calc'!A0");
    expect(skuRows[0]["Tổng GMV"]).toBe(200_000); // Native number preserved!

    const overviewRows = XLSX.utils.sheet_to_json<(string | number)[]>(
      wb.Sheets["Tong_Quan_Dong_Tien"],
      { header: 1 }
    );
    expect(overviewRows[1][1]).toBe("'=EVIL_BRAND()");

    const claimRows = buildBulkClaimRows(result.flaggedOrders);
    expect(claimRows[0]["Mã đơn hàng"]).toBe(
      "'=HYPERLINK(\"https://evil.com\",\"CLICK\")"
    );
    expect(claimRows[0]["Tên sản phẩm"]).toBe("'=CMD|' /C calc'!A0");
  });
});

describe("Payment Security Helpers", () => {
  it("generates CSPRNG payment refs matching expected format", () => {
    const proRef = generatePaymentRef("pro");
    const agRef = generatePaymentRef("agency");
    expect(proRef).toMatch(/^SOISANPRO[A-Z2-9]{6}$/);
    expect(agRef).toMatch(/^SOISANAG[A-Z2-9]{6}$/);
  });

  it("matches merchant bank accounts strictly when configured", () => {
    expect(matchesConfiguredBankAccount("0987654321", "0987654321")).toBe(true);
    expect(matchesConfiguredBankAccount("0987-654-321", "0987654321")).toBe(true);
    expect(matchesConfiguredBankAccount("9999999999", "0987654321")).toBe(false);
    // Placeholder or omitted config stays safe/permissive
    expect(matchesConfiguredBankAccount("9999999999", "0123456789")).toBe(true);
    expect(matchesConfiguredBankAccount(undefined, "0987654321")).toBe(true);
  });
});
