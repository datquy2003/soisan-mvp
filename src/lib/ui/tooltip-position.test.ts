import { describe, expect, it } from "vitest";
import { computeTooltipPosition } from "./tooltip-position";

describe("computeTooltipPosition", () => {
  it("centers cleanly above anchor on desktop 1920x1080 when room is available", () => {
    const pos = computeTooltipPosition(
      { left: 600, top: 420, right: 620, bottom: 440, width: 20, height: 20 },
      1920,
      1080
    );

    expect(pos.placement).toBe("top");
    expect(pos.width).toBe(300);
    expect(pos.left).toBe(460); // 610 - 150
    expect(pos.top).toBe(412); // 420 - 8
  });

  it("clamps horizontally within Samsung S22 360px viewport near left and right edges", () => {
    const nearLeft = computeTooltipPosition(
      { left: 10, top: 400, right: 30, bottom: 420, width: 20, height: 20 },
      360,
      800
    );
    expect(nearLeft.left).toBe(12);
    expect(nearLeft.left + nearLeft.width).toBeLessThanOrEqual(348);

    const nearRight = computeTooltipPosition(
      { left: 325, top: 400, right: 345, bottom: 420, width: 20, height: 20 },
      360,
      800
    );
    expect(nearRight.left + nearRight.width).toBe(348);
    expect(nearRight.left).toBeGreaterThanOrEqual(12);
  });

  it("flips to bottom placement when anchor sits near top of viewport", () => {
    const pos = computeTooltipPosition(
      { left: 200, top: 40, right: 220, bottom: 60, width: 20, height: 20 },
      390,
      844
    );
    expect(pos.placement).toBe("bottom");
    expect(pos.top).toBe(68); // 60 + 8
  });
});
