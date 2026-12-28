import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

describe("Mobile iOS Safari anti-auto-zoom safeguard", () => {
  const globalsCss = fs.readFileSync(
    path.join(ROOT, "src/app/globals.css"),
    "utf8"
  );
  const layoutTsx = fs.readFileSync(
    path.join(ROOT, "src/app/layout.tsx"),
    "utf8"
  );

  it("enforces >= 16px computed font-size for focusable form controls on mobile and touch viewports", () => {
    expect(globalsCss).toContain(
      "@media (max-width: 767px), (hover: none) and (pointer: coarse)"
    );
    expect(globalsCss).toContain("font-size: max(16px, 1rem);");
    expect(globalsCss).toContain("scroll-margin-top: 132px;");
    expect(globalsCss).toContain("scroll-margin-bottom: 100px;");

    // Must cover text/number/date/email/password/tel/search inputs (via exclusion list), select, and textarea
    for (const excludedType of [
      'checkbox',
      'radio',
      'range',
      'file',
      'hidden',
      'color',
      'submit',
      'button',
      'reset',
    ]) {
      expect(globalsCss).toContain(`:not([type="${excludedType}"])`);
    }
    expect(globalsCss).toMatch(/,\s*select\s*\{/);
    expect(globalsCss).toMatch(/textarea\s*\{[\s\S]*?font-size:\s*max\(16px,\s*1rem\);/);
  });

  it("disables accidental double-tap zoom and orientation text inflation without breaking WCAG pinch-to-zoom", () => {
    expect(globalsCss).toContain("touch-action: manipulation;");
    expect(globalsCss).toContain("-webkit-text-size-adjust: 100%;");
    expect(layoutTsx).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(layoutTsx).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i);
  });

  it("does not apply inline fontSize styles directly on form controls that would override the CSS safeguard", () => {
    const tsxFiles = collectTsxFiles(path.join(ROOT, "src"));
    const offenders: string[] = [];
    const inlineFontSizePattern = /<(?:input|textarea|select)\b[^>]*fontSize/g;

    for (const file of tsxFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (inlineFontSizePattern.test(content)) {
        offenders.push(path.relative(ROOT, file));
      }
    }

    expect(offenders).toEqual([]);
  });
});
