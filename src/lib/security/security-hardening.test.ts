import fs from "node:fs";
import path from "node:path";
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
import {
  assertExcelBufferSize,
  assertExcelRowCount,
  isDangerousObjectKey,
  sanitizeExcelHeaderKey,
  sanitizeExcelText,
} from "@/lib/security/excel-safety";
import {
  createBoundedRateLimiter,
  getTrustedClientIp,
  validateAndNormalizeEmail,
  verifySameOriginRequest,
} from "@/lib/security/request-guards";
import { parseExcelWorkbook, parseSkuCogsFile } from "@/lib/parsers/common";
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
    expect(map.get("Cross-Origin-Opener-Policy")).toBe(
      "same-origin-allow-popups"
    );

    const csp = map.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("https://accounts.google.com/gsi/client");
    expect(csp).toContain("https://static.cloudflareinsights.com");
    expect(csp).toContain("frame-src 'self' https://accounts.google.com/gsi/");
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

describe("CSRF Origin / Fetch-Metadata Guard", () => {
  it("allows same-origin requests and blocks cross-site / mismatched Origin requests", () => {
    const sameOriginReq = new Request(
      "https://soisan-mvp.vercel.app/api/profile",
      {
        method: "PATCH",
        headers: {
          Origin: "https://soisan-mvp.vercel.app",
          "Sec-Fetch-Site": "same-origin",
        },
      }
    );
    expect(verifySameOriginRequest(sameOriginReq).ok).toBe(true);

    const crossOriginReq = new Request(
      "https://soisan-mvp.vercel.app/api/profile",
      {
        method: "PATCH",
        headers: {
          Origin: "https://evil-phishing.example",
          "Sec-Fetch-Site": "cross-site",
        },
      }
    );
    expect(verifySameOriginRequest(crossOriginReq).ok).toBe(false);

    const badRefererReq = new Request(
      "https://soisan-mvp.vercel.app/api/admin/users/11111111-2222-4333-8444-555555555555",
      {
        method: "DELETE",
        headers: {
          Referer: "https://evil-site.com/attack.html",
        },
      }
    );
    expect(verifySameOriginRequest(badRefererReq).ok).toBe(false);
  });
});

describe("PostgREST ILIKE Wildcard Injection Defense & Bounded Rate Limiter", () => {
  it("rejects wildcard % payloads and escapes valid underscore emails safely", () => {
    expect(validateAndNormalizeEmail("%@gmail.com").ok).toBe(false);
    expect(validateAndNormalizeEmail("le%@gmail.com").ok).toBe(false);
    expect(validateAndNormalizeEmail("admin*@gmail.com").ok).toBe(false);
    expect(validateAndNormalizeEmail("not-an-email").ok).toBe(false);

    const validWithUnderscore = validateAndNormalizeEmail("My_Shop.1@Gmail.com");
    expect(validWithUnderscore).toEqual({
      ok: true,
      email: "my_shop.1@gmail.com",
      ilikePattern: "my\\_shop.1@gmail.com",
    });
  });

  it("extracts trusted Vercel IP header over client-spoofable x-forwarded-for", () => {
    const req = new Request("https://soisan-mvp.vercel.app/api/auth/account-check", {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        "x-vercel-forwarded-for": "203.0.113.42, 10.0.0.1",
      },
    });
    expect(getTrustedClientIp(req)).toBe("203.0.113.42");

    // Cloudflare Orange Cloud on custom domain: prefers validated cf-connecting-ip + cf-ray
    const cfReq = new Request("https://soisan.io.vn/api/auth/account-check", {
      headers: {
        host: "soisan.io.vn",
        "cf-connecting-ip": "14.232.180.99",
        "cf-ray": "a6df78e58966095d-HKG",
        "x-vercel-forwarded-for": "172.70.143.12",
      },
    });
    expect(getTrustedClientIp(cfReq)).toBe("14.232.180.99");

    // Direct vercel.app requests must NEVER trust spoofed cf-connecting-ip headers
    const spoofedDirectReq = new Request("https://soisan-mvp.vercel.app/api/auth/account-check", {
      headers: {
        host: "soisan-mvp.vercel.app",
        "cf-connecting-ip": "8.8.8.8",
        "cf-ray": "a6df78e58966095d-HKG",
        "x-vercel-forwarded-for": "203.0.113.77",
      },
    });
    expect(getTrustedClientIp(spoofedDirectReq)).toBe("203.0.113.77");

    // Malformed cf-connecting-ip or missing cf-ray falls back to Vercel edge IP
    const malformedCfReq = new Request("https://soisan.io.vn/api/auth/account-check", {
      headers: {
        host: "soisan.io.vn",
        "cf-connecting-ip": "invalid-ip-string",
        "cf-ray": "a6df78e58966095d-HKG",
        "x-vercel-forwarded-for": "172.70.143.12",
      },
    });
    expect(getTrustedClientIp(malformedCfReq)).toBe("172.70.143.12");
  });

  it("enforces request limits and bounds in-memory map size cleanly", () => {
    const limiter = createBoundedRateLimiter({
      maxRequests: 2,
      windowMs: 1_000,
      maxEntries: 3,
    });
    const t0 = 10_000;
    expect(limiter.check("ip1", t0)).toBe(true);
    expect(limiter.check("ip1", t0 + 10)).toBe(true);
    expect(limiter.check("ip1", t0 + 20)).toBe(false); // 3rd request blocked
    expect(limiter.check("ip1", t0 + 1_001)).toBe(true); // Window expired

    limiter.check("ip2", t0 + 1_002);
    limiter.check("ip3", t0 + 1_003);
    limiter.check("ip4", t0 + 1_004);
    expect(limiter.size()).toBeLessThanOrEqual(3);
  });
});

describe("Excel Parser Prototype Safety & DoS Limits", () => {
  it("guards against dangerous prototype keys and oversized buffers/rows", () => {
    expect(isDangerousObjectKey("__proto__")).toBe(true);
    expect(isDangerousObjectKey("constructor")).toBe(true);
    expect(isDangerousObjectKey("prototype")).toBe(true);
    expect(isDangerousObjectKey("SKU-001")).toBe(false);

    expect(sanitizeExcelHeaderKey("__proto__", "Cột A")).toBe("Cột A (__proto__)");
    expect(() => assertExcelBufferSize(new Uint8Array(1024), 512)).toThrow(
      /vượt quá giới hạn dung lượng/
    );
    expect(() => assertExcelRowCount(100_001)).toThrow(/quá nhiều dòng/);
  });

  it("parses spreadsheets with 'toString' / '__proto__' headers or SKU names without corrupting objects", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Mã đơn hàng", "toString", "__proto__", "Tổng tiền thực nhận"],
      ["ORD-1", "val1", "val2", 150000],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Income");
    const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const preview = parseExcelWorkbook(new Uint8Array(bytes), "proto_test.xlsx", "shopee");
    expect(preview.headers).toContain("toString");
    expect(preview.headers).not.toContain("__proto__");
    expect(Object.getPrototypeOf(preview.rawRows[0])).toBeNull();
    expect(preview.rawRows[0]["toString"]).toBe("val1");

    const cogsWb = XLSX.utils.book_new();
    const cogsWs = XLSX.utils.aoa_to_sheet([
      ["Mã SKU", "Giá vốn"],
      ["__proto__", 99999],
      ["constructor", 88888],
      ["AO-THUN-01", 45000],
    ]);
    XLSX.utils.book_append_sheet(cogsWb, cogsWs, "COGS");
    const cogsBytes = XLSX.write(cogsWb, {
      type: "array",
      bookType: "xlsx",
    }) as ArrayBuffer;
    const cogs = parseSkuCogsFile(new Uint8Array(cogsBytes), "cogs.xlsx");
    expect(Object.prototype.hasOwnProperty.call(cogs, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cogs, "constructor")).toBe(false);
    expect(cogs["AO-THUN-01"]).toBe(45000);
  });
});

describe("Migration 011 Quota Trigger Binding & Mobile File Accept Guards", () => {
  it("ensures Migration 011 binds every DB quota, ticket, and banned-write trigger idempotently", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/011_bind_quota_triggers.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    const requiredTriggers = [
      "trg_enforce_shop_quota",
      "trg_enforce_session_quota",
      "trg_enforce_sku_costs_pro",
      "trg_enforce_ticket_tracking_pro",
      "trg_enforce_reconciled_order_insert_guard",
      "trg_shops_block_banned_write",
      "trg_audit_sessions_block_banned_write",
      "trg_sku_costs_block_banned_write",
      "trg_reconciled_orders_block_banned_write",
      "trg_protect_profile_privileged_columns",
      "revoke all on function public.is_profile_banned(uuid) from public, anon, authenticated",
    ];
    for (const token of requiredTriggers) {
      expect(sql).toContain(token);
    }
  });

  it("ensures all spreadsheet file inputs use SPREADSHEET_FILE_ACCEPT with mobile MIME types", () => {
    const files = [
      "src/components/UploadPanel.tsx",
      "src/components/CashflowTab.tsx",
      "src/components/SkuTab.tsx",
      "src/components/MultiFileWorkbench.tsx",
      "src/app/shops/[shopId]/page.tsx",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(src).toContain("accept={SPREADSHEET_FILE_ACCEPT}");
    }
  });
});
