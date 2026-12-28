import { describe, expect, it } from "vitest";
import {
  computeFocusCenterScrollDelta,
  computeNeededBodyBottomInset,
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
  it("returns 0 whenever an input is already cleanly visible between header and keyboard (zero bounce)", () => {
    // Near top of safe band (135..175 inside 128..396) => already visible, do NOT jump
    expect(
      computeFocusCenterScrollDelta({
        elementTop: 135,
        elementHeight: 40,
        viewportOffsetTop: 0,
        viewportHeight: 460,
        safeTop: 128,
        safeBottom: 396,
      })
    ).toBe(0);

    // Near bottom of safe band (340..380 inside 128..396) => already visible, do NOT jump
    expect(
      computeFocusCenterScrollDelta({
        elementTop: 340,
        elementHeight: 40,
        viewportOffsetTop: 0,
        viewportHeight: 460,
        safeTop: 128,
        safeBottom: 396,
      })
    ).toBe(0);
  });

  it("rescues a bottom card hidden behind iOS keyboard cleanly into the center safe band", () => {
    // safeTop=128, safeBottom=396 => targetCenterY = 248.6
    // Bottom session card input at elementTop=740, height=40 => center=760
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

  it("rescues an input hidden behind the sticky header downward into safe view", () => {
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

  it("accounts for non-zero visualViewport.offsetTop on iOS Safari", () => {
    const delta = computeFocusCenterScrollDelta({
      elementTop: 540,
      elementHeight: 40,
      viewportOffsetTop: 100,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    expect(delta).toBe(211);
  });

  it("rescues a tall textarea only if its top typing region is obstructed", () => {
    // Top already visible at 150 inside [128, 396 - 48] => 0
    expect(
      computeFocusCenterScrollDelta({
        elementTop: 150,
        elementHeight: 180,
        viewportOffsetTop: 0,
        viewportHeight: 460,
        safeTop: 128,
        safeBottom: 396,
      })
    ).toBe(0);

    // Top hidden below keyboard at 380 => align top cleanly below safeTop
    const delta = computeFocusCenterScrollDelta({
      elementTop: 380,
      elementHeight: 180,
      viewportOffsetTop: 0,
      viewportHeight: 460,
      safeTop: 128,
      safeBottom: 396,
    });
    expect(delta).toBe(240);
  });
});

describe("computeNeededBodyBottomInset", () => {
  it("returns 0 when the document already has enough natural scroll height", () => {
    expect(
      computeNeededBodyBottomInset({
        targetScrollY: 500,
        naturalScrollHeight: 2000,
        layoutInnerHeight: 844,
      })
    ).toBe(0);
  });

  it("computes the exact minimum padding needed when focusing the bottom-most card", () => {
    // naturalMaxScrollY = 1200 - 844 = 356; targetScrollY = 620 => deficit 264 + 32 = 296
    expect(
      computeNeededBodyBottomInset({
        targetScrollY: 620,
        naturalScrollHeight: 1200,
        layoutInnerHeight: 844,
      })
    ).toBe(296);
  });

  it("caps inset safely at 600px", () => {
    expect(
      computeNeededBodyBottomInset({
        targetScrollY: 2000,
        naturalScrollHeight: 900,
        layoutInnerHeight: 844,
      })
    ).toBe(600);
  });
});
