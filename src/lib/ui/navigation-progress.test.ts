import { describe, expect, it } from "vitest";
import {
  computeNextProgress,
  isNavItemPending,
  normalizePathname,
  resolveInternalNavTarget,
} from "./navigation-progress";

const BASE = {
  targetAttr: null,
  hasDownloadAttr: false,
  ariaDisabled: null,
  isModifiedClick: false,
  currentOrigin: "https://soisan.io.vn",
  currentPathname: "/",
  currentSearch: "",
};

describe("navigation-progress helpers", () => {
  describe("normalizePathname", () => {
    it("normalizes trailing slashes while preserving root slash", () => {
      expect(normalizePathname("/")).toBe("/");
      expect(normalizePathname("")).toBe("/");
      expect(normalizePathname("/dashboard/")).toBe("/dashboard");
      expect(normalizePathname("/audit/123")).toBe("/audit/123");
    });
  });

  describe("resolveInternalNavTarget", () => {
    it("resolves internal route transitions cleanly", () => {
      expect(
        resolveInternalNavTarget({ ...BASE, hrefAttr: "/dashboard" })
      ).toEqual({
        pathname: "/dashboard",
        routeKey: "/dashboard",
      });

      expect(
        resolveInternalNavTarget({
          ...BASE,
          currentPathname: "/profile",
          currentSearch: "?tab=info",
          hrefAttr: "/profile?tab=password",
        })
      ).toEqual({
        pathname: "/profile",
        routeKey: "/profile?tab=password",
      });
    });

    it("ignores same-route clicks and in-page hash anchors", () => {
      expect(resolveInternalNavTarget({ ...BASE, hrefAttr: "/" })).toBeNull();
      expect(
        resolveInternalNavTarget({ ...BASE, hrefAttr: "/#faq" })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({ ...BASE, hrefAttr: "#section-1" })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({
          ...BASE,
          currentPathname: "/pricing",
          hrefAttr: "/pricing/",
        })
      ).toBeNull();
    });

    it("ignores external links, special schemes, new tabs, downloads, modified and disabled clicks", () => {
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "https://www.facebook.com/soisan.io.vn",
        })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "mailto:support@soisan.io.vn",
        })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "/pricing",
          targetAttr: "_blank",
        })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "/sample.xlsx",
          hasDownloadAttr: true,
        })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "/dashboard",
          isModifiedClick: true,
        })
      ).toBeNull();
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "/dashboard",
          ariaDisabled: "true",
        })
      ).toBeNull();
    });
  });

  describe("computeNextProgress", () => {
    it("advances smoothly and caps asymptotically at 93", () => {
      let val = 0;
      for (let i = 0; i < 40; i += 1) {
        const next = computeNextProgress(val);
        expect(next).toBeGreaterThanOrEqual(val);
        expect(next).toBeLessThanOrEqual(93);
        val = next;
      }
      expect(val).toBe(93);
    });
  });

  describe("isNavItemPending", () => {
    it("marks only the target inactive nav item as pending", () => {
      expect(isNavItemPending("/dashboard", "/dashboard", "/")).toBe(true);
      expect(isNavItemPending("/pricing", "/dashboard", "/")).toBe(false);
      expect(isNavItemPending("/", "/dashboard", "/")).toBe(false);
      expect(isNavItemPending("/dashboard", "/dashboard", "/dashboard")).toBe(
        false
      );
      expect(isNavItemPending("/", "/", "/pricing")).toBe(true);
      expect(isNavItemPending("/admin", "/admin", "/dashboard")).toBe(true);
      expect(isNavItemPending("/dashboard", null, "/")).toBe(false);
    });
  });
});
