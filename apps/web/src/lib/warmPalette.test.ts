import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const srcRoot = path.resolve(__dirname, "..");

function readSrc(relativePath: string): string {
  return readFileSync(path.join(srcRoot, relativePath), "utf8");
}

const LEFTOVER_BLUES = [
  "#46caeb",
  "#00ceb6",
  "#FF6692",
  "#16CDC7",
  "#00A1FF",
  "#EFF4FA",
  "#080840",
  "#60a5fa",
  "#0070f3",
  "#00a1ff",
];

describe("warm palette alignment", () => {
  it("keeps default status tokens on the Warm palette", () => {
    const css = readSrc("app/css/theme/default-colors.css");
    expect(css).toMatch(/--color-info:\s*var\(--color-primary\)/);
    expect(css).toMatch(/--color-success:\s*#15803d/i);
    expect(css).toMatch(/--color-warning:\s*#b45309/i);
    expect(css).toMatch(/--color-error:\s*#ba1a1a/i);
    for (const hex of LEFTOVER_BLUES) {
      expect(css.toLowerCase()).not.toContain(hex.toLowerCase());
    }
  });

  it("uses Warm ink and amber on the favicon", () => {
    const svg = readSrc("app/icon.svg");
    expect(svg).toContain("#2c2118");
    expect(svg).toContain("#e8a05a");
    expect(svg.toLowerCase()).not.toContain("#080840");
    expect(svg.toLowerCase()).not.toContain("#60a5fa");
  });

  it("keeps dark info text on the Warm accent", () => {
    const css = readSrc("app/css/theme/dark-colors.css");
    expect(css).toMatch(/--color-info:\s*var\(--color-dark-primary\)/);
  });

  it("keeps dark and global tokens free of leftover blues", () => {
    const dark = readSrc("app/css/theme/dark-colors.css");
    const globals = readSrc("app/css/globals.css");
    for (const hex of LEFTOVER_BLUES) {
      expect(dark.toLowerCase()).not.toContain(hex.toLowerCase());
      expect(globals.toLowerCase()).not.toContain(hex.toLowerCase());
    }
  });
});
