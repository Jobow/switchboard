export type ColorThemeId =
  | "warm"
  | "indigo"
  | "emerald"
  | "violet"
  | "amber"
  | "rose"
  | "slate";

export type ColorThemeMeta = {
  id: ColorThemeId;
  name: string;
  description: string;
  /** Primary brand / rail swatch */
  railSwatch: string;
  /** Accent / interactive swatch */
  accentSwatch: string;
  /** Soft tint swatch */
  softSwatch: string;
};

export const COLOR_THEME_STORAGE_KEY = "switchboard.colorTheme";
export const DEFAULT_COLOR_THEME: ColorThemeId = "warm";

export const COLOR_THEMES: readonly ColorThemeMeta[] = [
  {
    id: "warm",
    name: "Warm",
    description: "Warm ink rail and amber accents",
    railSwatch: "#2c2118",
    accentSwatch: "#c56a12",
    softSwatch: "#f6e6d3",
  },
  {
    id: "indigo",
    name: "Indigo",
    description: "Classic Switchboard navy & cobalt",
    railSwatch: "#080840",
    accentSwatch: "#0070f3",
    softSwatch: "#e0f0ff",
  },
  {
    id: "emerald",
    name: "Emerald",
    description: "Deep forest rail & crisp emerald accents",
    railSwatch: "#064e3b",
    accentSwatch: "#059669",
    softSwatch: "#d1fae5",
  },
  {
    id: "violet",
    name: "Violet",
    description: "Royal plum rail & vivid violet highlights",
    railSwatch: "#2e1065",
    accentSwatch: "#7c3aed",
    softSwatch: "#ede9fe",
  },
  {
    id: "amber",
    name: "Sunset",
    description: "Warm espresso rail & amber-gold accents",
    railSwatch: "#451a03",
    accentSwatch: "#d97706",
    softSwatch: "#fef3c7",
  },
  {
    id: "rose",
    name: "Rose",
    description: "Burgundy rail & vibrant crimson-rose accents",
    railSwatch: "#4c0519",
    accentSwatch: "#e11d48",
    softSwatch: "#ffe4e6",
  },
  {
    id: "slate",
    name: "Graphite",
    description: "Minimal slate rail & cool steel accents",
    railSwatch: "#0f172a",
    accentSwatch: "#475569",
    softSwatch: "#e2e8f0",
  },
] as const;

const VALID_IDS = new Set<string>(COLOR_THEMES.map((t) => t.id));

export function isValidColorTheme(value: unknown): value is ColorThemeId {
  return typeof value === "string" && VALID_IDS.has(value);
}

export function resolveColorTheme(value: unknown): ColorThemeId {
  return isValidColorTheme(value) ? value : DEFAULT_COLOR_THEME;
}

export function getColorThemeMeta(id: ColorThemeId): ColorThemeMeta {
  return (
    COLOR_THEMES.find((theme) => theme.id === id) ?? COLOR_THEMES[0]
  );
}

export function applyColorThemeToDocument(theme: ColorThemeId): void {
  if (typeof document === "undefined") return;
  const resolved = resolveColorTheme(theme);
  if (resolved === DEFAULT_COLOR_THEME) {
    document.documentElement.removeAttribute("data-color-theme");
  } else {
    document.documentElement.setAttribute("data-color-theme", resolved);
  }
}

export function readStoredColorTheme(): ColorThemeId {
  if (typeof window === "undefined") return DEFAULT_COLOR_THEME;
  try {
    return resolveColorTheme(window.localStorage.getItem(COLOR_THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_COLOR_THEME;
  }
}

export function persistColorTheme(theme: ColorThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COLOR_THEME_STORAGE_KEY, resolveColorTheme(theme));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

/**
 * Inline script run in <head> before hydration so the saved theme is applied
 * immediately without a flash of the default palette.
 */
export const COLOR_THEME_INIT_SCRIPT = `(function(){try{var k="${COLOR_THEME_STORAGE_KEY}";var v=localStorage.getItem(k);var ok={"indigo":1,"emerald":1,"violet":1,"amber":1,"rose":1,"slate":1};if(v&&ok[v]){document.documentElement.setAttribute("data-color-theme",v);}}catch(e){}})();`;
