import { describe, expect, it } from "vitest";
import {
  buildGuardedHistoryState,
  getRouteDisplayName,
  hasUnsavedHistorySentinel,
  isUnsavedNavigationGuardActive,
  setUnsavedNavigationGuardActive,
  shouldGuardMultiFileWork,
  shouldInterceptAnchorClick,
  UNSAVED_GUARD_INTERCEPT_EVENT,
  UNSAVED_HISTORY_GUARD_KEY,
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
    expect(getRouteDisplayName("/privacy")).toBe("Chính sách bảo mật");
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

describe("shouldGuardMultiFileWork", () => {
  it("guards when files are queued or actively processing, and stops when all files are saved & idle", () => {
    expect(shouldGuardMultiFileWork(null)).toBe(false);
    expect(
      shouldGuardMultiFileWork({
        isProcessing: false,
        mode: "batch",
        totalFiles: 0,
        savedCount: 0,
        unsavedCount: 0,
        currentIndex: 0,
        currentTotal: 0,
      })
    ).toBe(false);

    // 15 queued files not yet started
    expect(
      shouldGuardMultiFileWork({
        isProcessing: false,
        mode: "batch",
        totalFiles: 15,
        savedCount: 0,
        unsavedCount: 15,
        currentIndex: 0,
        currentTotal: 0,
      })
    ).toBe(true);

    // Partially saved & still running (5/15)
    expect(
      shouldGuardMultiFileWork({
        isProcessing: true,
        mode: "batch",
        totalFiles: 15,
        savedCount: 5,
        unsavedCount: 10,
        currentIndex: 6,
        currentTotal: 15,
      })
    ).toBe(true);

    // All 15/15 saved and idle -> safe to navigate freely
    expect(
      shouldGuardMultiFileWork({
        isProcessing: false,
        mode: "batch",
        totalFiles: 15,
        savedCount: 15,
        unsavedCount: 0,
        currentIndex: 0,
        currentTotal: 0,
      })
    ).toBe(false);
  });
});

describe("Browser history sentinel helpers", () => {
  it("preserves existing Next.js history state keys while attaching and detecting the sentinel", () => {
    const nextInternal = { __NA: true, tree: ["root", { children: [] }] };
    const guarded = buildGuardedHistoryState(nextInternal);

    expect(guarded.__NA).toBe(true);
    expect(guarded.tree).toEqual(nextInternal.tree);
    expect(guarded[UNSAVED_HISTORY_GUARD_KEY]).toBe(true);

    expect(hasUnsavedHistorySentinel(guarded)).toBe(true);
    expect(hasUnsavedHistorySentinel(nextInternal)).toBe(false);
    expect(hasUnsavedHistorySentinel(null)).toBe(false);
    expect(hasUnsavedHistorySentinel("invalid")).toBe(false);
  });
});

describe("Unsaved navigation guard coordination state", () => {
  it("toggles active guard state synchronously and cleanly resets back to inactive", () => {
    setUnsavedNavigationGuardActive(false);
    expect(isUnsavedNavigationGuardActive()).toBe(false);

    setUnsavedNavigationGuardActive(true);
    expect(isUnsavedNavigationGuardActive()).toBe(true);

    // Repeated clicks on the same internal href remain interceptable while guard stays active
    expect(shouldInterceptAnchorClick(makeCtx({ href: "/pricing" }))).toBe("/pricing");
    expect(shouldInterceptAnchorClick(makeCtx({ href: "/pricing" }))).toBe("/pricing");
    expect(UNSAVED_GUARD_INTERCEPT_EVENT).toBe("soisan-unsaved-guard-intercept");

    setUnsavedNavigationGuardActive(false);
    expect(isUnsavedNavigationGuardActive()).toBe(false);
  });
});
