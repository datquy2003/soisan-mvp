import { describe, it, expect } from "vitest";
import {
  getInitials,
  MAX_AVATAR_DATA_URL_LENGTH,
  resolveEffectiveAvatarUrl,
  sanitizePhoneNumber,
  sanitizeShopUrl,
  validateAuthFormInput,
  validateAvatarUrl,
  validateSupportReportInput,
} from "./validation";

describe("getInitials", () => {
  it("computes clean 2-letter initials from Vietnamese names and email fallback", () => {
    expect(getInitials("Lê Đạt Quý")).toBe("LQ");
    expect(getInitials("Minh Anh")).toBe("MA");
    expect(getInitials("SoiSan")).toBe("SO");
    expect(getInitials("", "shopabc@gmail.com")).toBe("SH");
    expect(getInitials("", "")).toBe("SS");
  });
});

describe("sanitizeShopUrl", () => {
  it("allows empty optional URLs cleanly", () => {
    expect(sanitizeShopUrl("")).toEqual({ ok: true, value: "" });
    expect(sanitizeShopUrl("   ")).toEqual({ ok: true, value: "" });
  });

  it("auto-prepends https:// for valid Shopee and TikTok Shop URLs", () => {
    const shopee = sanitizeShopUrl("shopee.vn/minhanh_store");
    expect(shopee).toEqual({
      ok: true,
      value: "https://shopee.vn/minhanh_store",
    });

    const tiktok = sanitizeShopUrl("https://www.tiktok.com/@minhanh.shop");
    expect(tiktok).toEqual({
      ok: true,
      value: "https://www.tiktok.com/@minhanh.shop",
    });
  });

  it("strictly blocks XSS and malformed URLs", () => {
    expect(sanitizeShopUrl("javascript:alert(1)").ok).toBe(false);
    expect(sanitizeShopUrl("DATA:text/html,<script>alert(1)</script>").ok).toBe(
      false
    );
    expect(sanitizeShopUrl("vbscript:msgbox(1)").ok).toBe(false);
    expect(sanitizeShopUrl("khong_phai_link").ok).toBe(false);
  });
});

describe("sanitizePhoneNumber", () => {
  it("accepts blank optional phones and normalizes Vietnamese phone numbers", () => {
    expect(sanitizePhoneNumber("")).toEqual({ ok: true, value: "" });
    expect(sanitizePhoneNumber("0912 345.678")).toEqual({
      ok: true,
      value: "0912345678",
    });
    expect(sanitizePhoneNumber("+84 912-345-678")).toEqual({
      ok: true,
      value: "+84912345678",
    });
  });

  it("rejects non-numeric or too-short phone strings", () => {
    expect(sanitizePhoneNumber("12345").ok).toBe(false);
    expect(sanitizePhoneNumber("abc0912345678").ok).toBe(false);
  });
});

describe("validateAvatarUrl", () => {
  it("accepts null, Google HTTPS URLs, and compressed WebP/JPEG/PNG data URLs", () => {
    expect(validateAvatarUrl(null)).toEqual({ ok: true, value: null });
    expect(
      validateAvatarUrl("https://lh3.googleusercontent.com/a/photo123")
    ).toEqual({
      ok: true,
      value: "https://lh3.googleusercontent.com/a/photo123",
    });
    expect(validateAvatarUrl("data:image/webp;base64,UklGRh4AAABXRUJQ")).toEqual({
      ok: true,
      value: "data:image/webp;base64,UklGRh4AAABXRUJQ",
    });
  });

  it("blocks SVG data URLs (XSS vector), http URLs, and oversized payloads", () => {
    expect(
      validateAvatarUrl("data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=")
        .ok
    ).toBe(false);
    expect(validateAvatarUrl("http://insecure.example.com/a.jpg").ok).toBe(false);
    const huge = `data:image/jpeg;base64,${"A".repeat(MAX_AVATAR_DATA_URL_LENGTH + 10)}`;
    expect(validateAvatarUrl(huge).ok).toBe(false);
  });

  it("never resurrects Google OAuth avatar after user explicitly deletes avatar", () => {
    const googlePic = "https://lh3.googleusercontent.com/a/user-pic=s96-c";
    // Fresh Google user (untouched null) gets OAuth photo by default
    expect(
      resolveEffectiveAvatarUrl({
        profileAvatarUrl: null,
        oauthAvatarUrl: googlePic,
        avatarRemovedFlag: false,
      })
    ).toBe(googlePic);

    // Explicit deletion stores "" sentinel -> MUST return null even if Google re-injects picture
    expect(
      resolveEffectiveAvatarUrl({
        profileAvatarUrl: "",
        oauthAvatarUrl: googlePic,
        avatarRemovedFlag: false,
      })
    ).toBeNull();

    // Explicit avatarRemovedFlag also blocks OAuth fallback
    expect(
      resolveEffectiveAvatarUrl({
        profileAvatarUrl: null,
        oauthAvatarUrl: googlePic,
        avatarRemovedFlag: true,
      })
    ).toBeNull();

    // Custom uploaded photo overrides everything
    expect(
      resolveEffectiveAvatarUrl({
        profileAvatarUrl: "data:image/webp;base64,UklGRh4AAABXRUJQ",
        oauthAvatarUrl: googlePic,
        avatarRemovedFlag: false,
      })
    ).toBe("data:image/webp;base64,UklGRh4AAABXRUJQ");
  });
});

describe("validateSupportReportInput", () => {
  it("accepts valid reports and rejects short or invalid fields", () => {
    const valid = validateSupportReportInput({
      category: "excel_parse",
      title: "Lỗi đọc file Shopee tháng 12",
      description: "Mình kéo thả file Order.income.xlsx vào thì bị thiếu cột phí dịch vụ.",
      pagePath: "/dashboard",
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.pagePath).toBe("/dashboard");
    }

    expect(
      validateSupportReportInput({
        category: "invalid_cat",
        title: "Valid title",
        description: "Valid long description text here",
      }).ok
    ).toBe(false);

    expect(
      validateSupportReportInput({
        category: "other",
        title: "Ngắn",
        description: "Quá ngắn",
      }).ok
    ).toBe(false);
  });
});

describe("validateAuthFormInput", () => {
  it("enforces Vietnamese validation rules for login, signup (name 2-80 chars), and forgot", () => {
    expect(
      validateAuthFormInput({ mode: "login", email: "", password: "" }).ok
    ).toBe(false);
    expect(
      validateAuthFormInput({
        mode: "login",
        email: "invalid-email",
        password: "password123",
      }).ok
    ).toBe(false);
    expect(
      validateAuthFormInput({
        mode: "login",
        email: "shop@soisan.io.vn",
        password: "123",
      }).ok
    ).toBe(false);
    expect(
      validateAuthFormInput({
        mode: "login",
        email: "shop@soisan.io.vn",
        password: "password123",
      }).ok
    ).toBe(true);

    // Signup requires fullName 2..80 chars
    expect(
      validateAuthFormInput({
        mode: "signup",
        fullName: "A",
        email: "shop@soisan.io.vn",
        password: "password123",
      }).ok
    ).toBe(false);
    expect(
      validateAuthFormInput({
        mode: "signup",
        fullName: "A".repeat(81),
        email: "shop@soisan.io.vn",
        password: "password123",
      }).ok
    ).toBe(false);
    expect(
      validateAuthFormInput({
        mode: "signup",
        fullName: "Nguyễn Minh Anh",
        email: "shop@soisan.io.vn",
        password: "password123",
      }).ok
    ).toBe(true);

    // Forgot mode validates email only
    expect(
      validateAuthFormInput({
        mode: "forgot",
        email: "shop@soisan.io.vn",
      }).ok
    ).toBe(true);
  });
});
