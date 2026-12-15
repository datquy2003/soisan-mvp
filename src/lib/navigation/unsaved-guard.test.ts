import { describe, expect, it } from "vitest";
import {
  getRouteDisplayName,
  shouldInterceptAnchorClick,
  type AnchorClickContext,
} from "./unsaved-guard";

function makeCtx(overrides: Partial<AnchorClickContext> = {}): AnchorClickContext {
  return {
    href: "/dashboard",
    target: null,
    hasDownloadAttr: false,
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    currentOrigin: "https://soisan-mvp.vercel.app",
    ...overrides,
  };
}

describe("getRouteDisplayName", () => {
  it("maps main navigation routes to Vietnamese labels", () => {
    expect(getRouteDisplayName("/")).toBe("trang soi file");
    expect(getRouteDisplayName("/dashboard")).toBe("Lịch sử & Shop");
    expect(getRouteDisplayName("/pricing")).toBe("Gói Pro");
    expect(getRouteDisplayName("/guide")).toBe("Hướng dẫn");
    expect(getRouteDisplayName("/login")).toBe("Đăng nhập");
    expect(getRouteDisplayName("/profile?tab=info")).toBe("Thông tin Shop");
    expect(getRouteDisplayName("/profile?tab=password")).toBe("Đổi mật khẩu");
    expect(getRouteDisplayName("/admin")).toBe("Quản trị");
    expect(getRouteDisplayName("/admin?tab=reports")).toBe("Quản trị & Báo cáo");
    expect(getRouteDisplayName("/unknown/path")).toBe("trang khác");
  });
});

describe("shouldInterceptAnchorClick", () => {
  it("intercepts normal left-clicks on same-origin internal links", () => {
    expect(shouldInterceptAnchorClick(makeCtx({ href: "/dashboard" }))).toBe("/dashboard");
    expect(
      shouldInterceptAnchorClick(makeCtx({ href: "https://soisan-mvp.vercel.app/pricing?ref=nav" }))
    ).toBe("/pricing?ref=nav");
    expect(shouldInterceptAnchorClick(makeCtx({ href: "/guide#faq" }))).toBe("/guide#faq");
  });

  it("ignores clicks already handled/prevented or non-primary mouse buttons", () => {
    expect(shouldInterceptAnchorClick(makeCtx({ defaultPrevented: true }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ button: 1 }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ button: 2 }))).toBeNull();
  });

  it("ignores modifier clicks intended to open a new tab or window", () => {
    expect(shouldInterceptAnchorClick(makeCtx({ metaKey: true }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ ctrlKey: true }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ shiftKey: true }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ altKey: true }))).toBeNull();
  });

  it("ignores downloads, external origins, _blank targets, and non-navigation schemes", () => {
    expect(shouldInterceptAnchorClick(makeCtx({ hasDownloadAttr: true }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ target: "_blank" }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ href: "https://shopee.vn/shop" }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ href: "#section-1" }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ href: "mailto:support@soisan.vn" }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ href: "blob:https://soisan-mvp.vercel.app/123" }))).toBeNull();
    expect(shouldInterceptAnchorClick(makeCtx({ href: null }))).toBeNull();
  });
});
