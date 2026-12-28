import { describe, expect, it } from "vitest";
import {
  computeFocusCenterScrollDelta,
  computeKeyboardBottomInset,
  isMobileFocusEntryElement,
} from "./mobile-focus-center";

describe("isMobileFocusEntryElement", () => {
  const makeNode = (
    tagName: string,
    opts: { type?: string; disabled?: boolean; readOnly?: boolean } = {}
  ): EventTarget =>
    ({
      tagName,
      disabled: opts.disabled ?? false,
      readOnly: opts.readOnly ?? false,
      getAttribute: (name: string) =>
        name === "type" ? (opts.type ?? null) : null,
    }) as unknown as EventTarget;

  it("matches editable text, number, email, password, date inputs, textarea, and select", () => {
    expect(isMobileFocusEntryElement(makeNode("INPUT"))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { type: "text" }))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { type: "email" }))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { type: "password" }))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { type: "number" }))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { type: "date" }))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { type: "tel" }))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("TEXTAREA"))).toBe(true);
    expect(isMobileFocusEntryElement(makeNode("SELECT"))).toBe(true);
  });

  it("ignores non-text inputs, buttons, disabled, and readOnly fields", () => {
    for (const type of ["checkbox", "radio", "range", "file", "hidden", "submit", "button"]) {
      expect(isMobileFocusEntryElement(makeNode("INPUT", { type }))).toBe(false);
    }
    expect(isMobileFocusEntryElement(makeNode("INPUT", { readOnly: true }))).toBe(false);
    expect(isMobileFocusEntryElement(makeNode("INPUT", { disabled: true }))).toBe(false);
    expect(isMobileFocusEntryElement(makeNode("BUTTON"))).toBe(false);
    expect(isMobileFocusEntryElement(null)).toBe(false);
  });
});

describe("computeFocusCenterScrollDelta", () => {
  it("scrolls a bottom card hidden behind iOS keyboard cleanly into the center safe band", () => {
    // iPhone viewport: visualViewport 460px tall above keyboard, sticky header 112px,
    // safeTop=128, safeBottom=396 => targetCenterY = 128 + 268 * 0.45 = 248.6
    // Bottom session card input sits at elementTop=740, height=40 => center=760
    const delta = computeFocusCenterScrollDelta({
      elementTop: 740,
      elementHeight: 40,
      viewportOffsetTop: 0,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    expect(delta).toBe(511);
  });

  it("scrolls an input hidden behind the sticky header downward into safe view", () => {
    const delta = computeFocusCenterScrollDelta({
      elementTop: 40,
      elementHeight: 40,
      viewportOffsetTop: 0,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    expect(delta).toBeLessThan(-150);
  });

  it("returns 0 when the input is already comfortably centered inside deadband", () => {
    const delta = computeFocusCenterScrollDelta({
      elementTop: 225,
      elementHeight: 40,
      viewportOffsetTop: 0,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    expect(delta).toBe(0);
  });

  it("accounts for non-zero visualViewport.offsetTop on iOS Safari", () => {
    const delta = computeFocusCenterScrollDelta({
      elementTop: 540,
      elementHeight: 40,
      viewportOffsetTop: 100,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    // visualCenterY = (540 - 100) + 20 = 460; targetCenterY = 248.6 => +211
    expect(delta).toBe(211);
  });

  it("aligns the top of a tall textarea below safeTop instead of clipping its top", () => {
    const delta = computeFocusCenterScrollDelta({
      elementTop: 320,
      elementHeight: 180,
      viewportOffsetTop: 0,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    // targetTop = 128 + 12 = 140 => delta = 320 - 140 = 180
    expect(delta).toBe(180);
  });
});

describe("computeKeyboardBottomInset", () => {
  it("provides generous runway when iOS visualViewport shrinks under keyboard", () => {
    const inset = computeKeyboardBottomInset(844, 450);
    expect(inset).toBeGreaterThanOrEqual(450);
    expect(inset).toBeLessThanOrEqual(600);
  });

  it("provides baseline bottom runway even when layout and visual viewport match (Android / pre-animation)", () => {
    const inset = computeKeyboardBottomInset(450, 450);
    expect(inset).toBeGreaterThanOrEqual(160);
    expect(inset).toBeLessThanOrEqual(340);
  });

  it("returns 0 for invalid heights", () => {
    expect(computeKeyboardBottomInset(0, 450)).toBe(0);
    expect(computeKeyboardBottomInset(844, 0)).toBe(0);
  });
});
