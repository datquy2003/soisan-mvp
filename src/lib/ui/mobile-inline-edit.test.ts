import { describe, expect, it, vi } from "vitest";
import {
  computePreFocusScrollPlan,
  focusVisibleInputWithoutJump,
} from "./mobile-inline-edit";

describe("computePreFocusScrollPlan", () => {
  it("skips scrolling only when already dead-center within ±16px", () => {
    // iPhone 844px, header 114px => safeTop=130, estKb=422, safeBottom=382, targetTop=225
    const plan = computePreFocusScrollPlan({
      elementTop: 225,
      elementHeight: 40,
      headerBottom: 114,
      viewportHeight: 844,
      currentScrollY: 1200,
      naturalScrollHeight: 4000,
    });
    expect(plan.shouldScroll).toBe(false);
    expect(plan.neededBodyPaddingBottom).toBe(0);
  });

  it("glides a high-up card smoothly DOWN into center when scrollY has room above", () => {
    const plan = computePreFocusScrollPlan({
      elementTop: 140,
      elementHeight: 40,
      headerBottom: 114,
      viewportHeight: 844,
      currentScrollY: 1200,
      naturalScrollHeight: 4000,
    });
    expect(plan.shouldScroll).toBe(true);
    // Moves element down from 140 -> ~225 (scrollY decreases by ~85px)
    expect(plan.targetScrollY).toBeLessThan(1150);
    expect(plan.targetScrollY).toBeGreaterThan(1050);
    expect(plan.neededBodyPaddingBottom).toBe(0);
  });

  it("scrolls a bottom card synchronously into the upper-middle safe band before focus", () => {
    // Bottom card at Y=720 on 844px iPhone
    const plan = computePreFocusScrollPlan({
      elementTop: 720,
      elementHeight: 40,
      headerBottom: 114,
      viewportHeight: 844,
      currentScrollY: 2000,
      naturalScrollHeight: 4000,
    });
    expect(plan.shouldScroll).toBe(true);
    // Moves element from Y=720 up into ~244px band (delta ~ +476px)
    expect(plan.targetScrollY).toBeGreaterThan(2400);
    expect(plan.targetScrollY).toBeLessThan(2600);
    // Plenty of natural document height below => 0 body padding needed
    expect(plan.neededBodyPaddingBottom).toBe(0);
  });

  it("adds exact minimum bottom padding only when the card is at the very end of the document", () => {
    // Document ends shortly below the card (naturalMaxScrollY = 2600 - 844 = 1756)
    const plan = computePreFocusScrollPlan({
      elementTop: 720,
      elementHeight: 40,
      headerBottom: 114,
      viewportHeight: 844,
      currentScrollY: 1756,
      naturalScrollHeight: 2600,
    });
    expect(plan.shouldScroll).toBe(true);
    expect(plan.neededBodyPaddingBottom).toBeGreaterThan(350);
    expect(plan.neededBodyPaddingBottom).toBeLessThanOrEqual(720);
  });

  it("also repositions cards partially clipped behind the sticky header downward into view", () => {
    const plan = computePreFocusScrollPlan({
      elementTop: 70,
      elementHeight: 40,
      headerBottom: 114,
      viewportHeight: 844,
      currentScrollY: 1000,
      naturalScrollHeight: 4000,
    });
    expect(plan.shouldScroll).toBe(true);
    expect(plan.targetScrollY).toBeLessThan(900);
    expect(plan.neededBodyPaddingBottom).toBe(0);
  });
});

describe("focusVisibleInputWithoutJump", () => {
  it("focuses only visible inputs with preventScroll=true and skips hidden duplicates", () => {
    const focusVisible = vi.fn();
    const focusHidden = vi.fn();
    vi.stubGlobal("document", { activeElement: null });

    focusVisibleInputWithoutJump({
      offsetParent: null,
      focus: focusHidden,
    } as unknown as HTMLInputElement);
    focusVisibleInputWithoutJump({
      offsetParent: {},
      focus: focusVisible,
    } as unknown as HTMLInputElement);

    expect(focusHidden).not.toHaveBeenCalled();
    expect(focusVisible).toHaveBeenCalledTimes(1);
    expect(focusVisible).toHaveBeenCalledWith({ preventScroll: true });
    vi.unstubAllGlobals();
  });
});
