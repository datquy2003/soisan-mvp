import { describe, expect, it, vi } from "vitest";
import { focusVisibleInputWithoutJump } from "./mobile-focus-center";

describe("focusVisibleInputWithoutJump", () => {
  it("focuses a visible input with preventScroll=true", () => {
    const focus = vi.fn();
    const fakeDoc = { activeElement: null };
    vi.stubGlobal("document", fakeDoc);

    const visibleEl = {
      offsetParent: {},
      focus,
    } as unknown as HTMLInputElement;

    focusVisibleInputWithoutJump(visibleEl);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    vi.unstubAllGlobals();
  });

  it("skips hidden responsive duplicates (offsetParent === null) and already-focused elements", () => {
    const focusHidden = vi.fn();
    const focusActive = vi.fn();
    const activeEl = {
      offsetParent: {},
      focus: focusActive,
    } as unknown as HTMLInputElement;

    vi.stubGlobal("document", { activeElement: activeEl });

    focusVisibleInputWithoutJump(null);
    focusVisibleInputWithoutJump({
      offsetParent: null,
      focus: focusHidden,
    } as unknown as HTMLInputElement);
    focusVisibleInputWithoutJump(activeEl);

    expect(focusHidden).not.toHaveBeenCalled();
    expect(focusActive).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
