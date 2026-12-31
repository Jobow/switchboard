import { describe, expect, it } from "vitest";
import {
  COLOR_THEMES,
  COLOR_THEME_INIT_SCRIPT,
  DEFAULT_COLOR_THEME,
  getColorThemeMeta,
  isValidColorTheme,
  resolveColorTheme,
} from "./colorThemes";

describe("colorThemes", () => {
  it("exposes 7 unique themes with hex swatches and a warm default", () => {
    expect(COLOR_THEMES).toHaveLength(7);
    const ids = new Set(COLOR_THEMES.map((t) => t.id));
    expect(ids.size).toBe(7);
    expect(ids.has("warm")).toBe(true);
    expect(DEFAULT_COLOR_THEME).toBe("warm");
    const warm = getColorThemeMeta("warm");
    expect(warm.name).toBe("Warm");
    expect(warm.railSwatch).toBe("#2c2118");
    expect(warm.accentSwatch).toBe("#c56a12");
    expect(warm.softSwatch).toBe("#f6e6d3");
    for (const theme of COLOR_THEMES) {
      expect(theme.railSwatch).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(theme.accentSwatch).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(theme.softSwatch).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(theme.name.length).toBeGreaterThan(0);
    }
  });

  it("validates and resolves theme identifiers safely", () => {
    expect(isValidColorTheme("warm")).toBe(true);
    expect(isValidColorTheme("indigo")).toBe(true);
    expect(isValidColorTheme("emerald")).toBe(true);
    expect(isValidColorTheme("violet")).toBe(true);
    expect(isValidColorTheme("amber")).toBe(true);
    expect(isValidColorTheme("rose")).toBe(true);
    expect(isValidColorTheme("slate")).toBe(true);

    expect(isValidColorTheme("neon")).toBe(false);
    expect(isValidColorTheme(null)).toBe(false);
    expect(isValidColorTheme(undefined)).toBe(false);
    expect(isValidColorTheme(123)).toBe(false);

    expect(resolveColorTheme("rose")).toBe("rose");
    expect(resolveColorTheme("indigo")).toBe("indigo");
    expect(resolveColorTheme("unknown")).toBe(DEFAULT_COLOR_THEME);
    expect(resolveColorTheme(null)).toBe(DEFAULT_COLOR_THEME);
  });

  it("returns metadata for each theme and references storage key in init script", () => {
    const emerald = getColorThemeMeta("emerald");
    expect(emerald.name).toBe("Emerald");
    expect(COLOR_THEME_INIT_SCRIPT).toContain("switchboard.colorTheme");
    expect(COLOR_THEME_INIT_SCRIPT).toContain("data-color-theme");
    expect(COLOR_THEME_INIT_SCRIPT).toContain('"indigo"');
    expect(COLOR_THEME_INIT_SCRIPT).not.toContain('"warm"');
  });
});
