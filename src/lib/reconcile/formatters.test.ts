import { describe, expect, it } from "vitest";
import {
  formatDecimalVi,
  formatPercentVi,
  formatVndInput,
  parseVndInput,
} from "@/lib/reconcile/formatters";

describe("Vietnamese financial formatters", () => {
  it("formats ratios consistently with comma decimals", () => {
    expect(formatPercentVi(0.551, 1)).toBe("55,1%");
    expect(formatPercentVi(0.1489, 2)).toBe("14,89%");
    expect(formatPercentVi(0.1047, 2)).toBe("10,47%");
    expect(formatPercentVi(-0.024, 1)).toBe("-2,4%");
    expect(formatPercentVi(-0.0001, 1)).toBe("0,0%");
    expect(formatPercentVi(Number.NaN, 2)).toBe("0,00%");
  });

  it("formats already-scaled decimal numbers with comma separator", () => {
    expect(formatDecimalVi(12.4, 1)).toBe("12,4");
    expect(formatDecimalVi(0, 2)).toBe("0,00");
    expect(formatDecimalVi(-0.001, 1)).toBe("0,0");
  });

  it("formats and parses VND COGS text inputs with thousand dots", () => {
    expect(formatVndInput(null)).toBe("");
    expect(formatVndInput(undefined)).toBe("");
    expect(formatVndInput(0)).toBe("0");
    expect(formatVndInput(30000)).toBe("30.000");
    expect(formatVndInput(235000)).toBe("235.000");
    expect(formatVndInput(-500)).toBe("0");

    expect(parseVndInput("")).toBeNull();
    expect(parseVndInput("   ")).toBeNull();
    expect(parseVndInput("30000")).toBe(30000);
    expect(parseVndInput("30.000")).toBe(30000);
    expect(parseVndInput("235.000₫")).toBe(235000);
    expect(parseVndInput("0")).toBe(0);
    expect(parseVndInput("9999999999999")).toBe(1_000_000_000);
  });
});
