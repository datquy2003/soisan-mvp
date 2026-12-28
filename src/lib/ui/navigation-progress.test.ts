import { describe, expect, it } from "vitest";
import {
  computeNextProgress,
  dispatchDataLoadEnd,
  dispatchDataLoadStart,
  doesRenderedRouteMatchPathname,
  getActiveDataLoadCount,
  isNavItemPending,
  normalizePathname,
  planRapidNavClick,
  resetActiveDataLoadCount,
  resolveInternalNavTarget,
  resolvePostCommitQueue,
  shouldCompleteTopBar,
  shouldSettleInFlightOnRouteChange,
  shouldShowInitialLoadBar,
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

  describe("rapid-tab navigation serialization & desync protection", () => {
    it("allows clicking current route when an outgoing navigation is already in-flight", () => {
      expect(
        resolveInternalNavTarget({
          ...BASE,
          hrefAttr: "/",
          allowSameRoute: true,
        })
      ).toEqual({
        pathname: "/",
        routeKey: "/",
      });
    });

    it("serializes rapid clicks A -> B -> C -> D so latest intent wins without overlapping transitions", () => {
      const targetDash = { pathname: "/dashboard", routeKey: "/dashboard" };
      const targetPricing = { pathname: "/pricing", routeKey: "/pricing" };
      const targetGuide = { pathname: "/guide", routeKey: "/guide" };
      const targetHome = { pathname: "/", routeKey: "/" };

      // Click 1: idle on "/" -> navigate immediately to /dashboard
      const step1 = planRapidNavClick(
        { activeRouteKey: "/", inFlight: null, queued: null },
        targetDash
      );
      expect(step1.action).toBe("navigate_now");
      expect(step1.shouldPreventDefault).toBe(false);
      expect(step1.nextState.inFlight).toEqual(targetDash);
      expect(step1.displayPendingPathname).toBe("/dashboard");

      // Click 2: double-click /dashboard while still loading -> ignore duplicate
      const step2 = planRapidNavClick(step1.nextState, targetDash);
      expect(step2.action).toBe("ignore_duplicate");
      expect(step2.shouldPreventDefault).toBe(true);
      expect(step2.nextState.queued).toBeNull();

      // Click 3: rapidly click /pricing while /dashboard is still loading -> queue /pricing
      const step3 = planRapidNavClick(step2.nextState, targetPricing);
      expect(step3.action).toBe("queue_after_inflight");
      expect(step3.shouldPreventDefault).toBe(true);
      expect(step3.nextState.inFlight).toEqual(targetDash);
      expect(step3.nextState.queued).toEqual(targetPricing);
      expect(step3.displayPendingPathname).toBe("/pricing");

      // Click 4: rapidly click /guide -> overwrites queued target to latest intent (/guide)
      const step4 = planRapidNavClick(step3.nextState, targetGuide);
      expect(step4.action).toBe("queue_after_inflight");
      expect(step4.shouldPreventDefault).toBe(true);
      expect(step4.nextState.queued).toEqual(targetGuide);
      expect(step4.displayPendingPathname).toBe("/guide");

      // Click 5: rapidly click back to /dashboard (which is ALREADY in-flight) -> drop queue, finish in-flight
      const step5 = planRapidNavClick(step4.nextState, targetDash);
      expect(step5.action).toBe("coalesce_keep_inflight");
      expect(step5.shouldPreventDefault).toBe(true);
      expect(step5.nextState.queued).toBeNull();
      expect(step5.displayPendingPathname).toBe("/dashboard");

      // Click 6: rapidly click back to origin "/" while /dashboard is still in-flight -> queue "/"
      const step6 = planRapidNavClick(step5.nextState, targetHome);
      expect(step6.action).toBe("queue_after_inflight");
      expect(step6.shouldPreventDefault).toBe(true);
      expect(step6.nextState.queued).toEqual(targetHome);
      expect(step6.displayPendingPathname).toBe("/");

      // Once /dashboard commits, post-commit queue flushes "/" cleanly
      expect(resolvePostCommitQueue("/dashboard", step6.nextState.queued)).toEqual(
        targetHome
      );
      // If queued target already matches committed route, flush returns null
      expect(resolvePostCommitQueue("/", targetHome)).toBeNull();
    });

    it("does not let unrelated same-pathname query updates prematurely settle an outgoing route navigation", () => {
      const outgoingDash = { pathname: "/dashboard", routeKey: "/dashboard" };
      expect(
        shouldSettleInFlightOnRouteChange({
          prevPathname: "/profile",
          nextPathname: "/profile",
          nextRouteKey: "/profile?tab=reports",
          inFlight: outgoingDash,
        })
      ).toBe(false);

      expect(
        shouldSettleInFlightOnRouteChange({
          prevPathname: "/profile",
          nextPathname: "/dashboard",
          nextRouteKey: "/dashboard",
          inFlight: outgoingDash,
        })
      ).toBe(true);

      // Query-only nav targeting /profile?tab=password settles cleanly when that exact routeKey commits
      expect(
        shouldSettleInFlightOnRouteChange({
          prevPathname: "/profile",
          nextPathname: "/profile",
          nextRouteKey: "/profile?tab=password",
          inFlight: { pathname: "/profile", routeKey: "/profile?tab=password" },
        })
      ).toBe(true);
    });

    it("detects URL-vs-rendered-route desync across both static and dynamic routes", () => {
      // Exact static matches
      expect(doesRenderedRouteMatchPathname("/", "/")).toBe(true);
      expect(doesRenderedRouteMatchPathname("/dashboard", "/dashboard")).toBe(
        true
      );
      expect(doesRenderedRouteMatchPathname("/pricing", "/pricing/")).toBe(
        true
      );

      // Desync caught immediately (the exact screenshot bug: URL=/dashboard while / body rendered!)
      expect(doesRenderedRouteMatchPathname("/", "/dashboard")).toBe(false);
      expect(doesRenderedRouteMatchPathname("/dashboard", "/")).toBe(false);
      expect(doesRenderedRouteMatchPathname("/pricing", "/guide")).toBe(false);

      // Dynamic segments
      expect(
        doesRenderedRouteMatchPathname("/audit/[sessionId]", "/audit/abc-123")
      ).toBe(true);
      expect(
        doesRenderedRouteMatchPathname("/shops/[shopId]", "/shops/shop-9")
      ).toBe(true);
      expect(
        doesRenderedRouteMatchPathname("/audit/[sessionId]", "/dashboard")
      ).toBe(false);
      expect(
        doesRenderedRouteMatchPathname("/audit/[sessionId]", "/audit/a/b")
      ).toBe(false);

      // Unmarked utility/404 pages never false-positive
      expect(doesRenderedRouteMatchPathname(null, "/anything")).toBe(true);
    });
  });

  describe("global data-loading progress bar coordination", () => {
    it("ref-counts concurrent data loads cleanly and never drops below 0", () => {
      resetActiveDataLoadCount();
      expect(getActiveDataLoadCount()).toBe(0);

      dispatchDataLoadStart();
      dispatchDataLoadStart();
      expect(getActiveDataLoadCount()).toBe(2);
      expect(shouldCompleteTopBar({ routeInFlight: false, activeDataLoads: 2 })).toBe(false);

      dispatchDataLoadEnd();
      expect(getActiveDataLoadCount()).toBe(1);
      expect(shouldCompleteTopBar({ routeInFlight: false, activeDataLoads: 1 })).toBe(false);

      dispatchDataLoadEnd();
      expect(getActiveDataLoadCount()).toBe(0);
      expect(shouldCompleteTopBar({ routeInFlight: false, activeDataLoads: 0 })).toBe(true);
      expect(shouldCompleteTopBar({ routeInFlight: true, activeDataLoads: 0 })).toBe(false);

      // Guard against accidental extra end calls
      dispatchDataLoadEnd();
      expect(getActiveDataLoadCount()).toBe(0);
    });

    it("activates initial top bar on reload, fresh post-login arrival, or active data load", () => {
      expect(
        shouldShowInitialLoadBar({
          navigationType: "reload",
          referrerPathname: null,
          activeDataLoads: 0,
        })
      ).toBe(true);
      expect(
        shouldShowInitialLoadBar({
          navigationType: "navigate",
          referrerPathname: "/login",
          activeDataLoads: 0,
        })
      ).toBe(true);
      expect(
        shouldShowInitialLoadBar({
          navigationType: "navigate",
          referrerPathname: "/auth/google-callback",
          activeDataLoads: 0,
        })
      ).toBe(true);
      expect(
        shouldShowInitialLoadBar({
          navigationType: "navigate",
          referrerPathname: null,
          activeDataLoads: 1,
        })
      ).toBe(true);
      expect(
        shouldShowInitialLoadBar({
          navigationType: "navigate",
          referrerPathname: null,
          activeDataLoads: 0,
        })
      ).toBe(false);
    });
  });
});
