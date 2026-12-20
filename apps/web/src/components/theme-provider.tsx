"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import {
  COLOR_THEMES,
  COLOR_THEME_STORAGE_KEY,
  DEFAULT_COLOR_THEME,
  applyColorThemeToDocument,
  persistColorTheme,
  readStoredColorTheme,
  resolveColorTheme,
  type ColorThemeId,
  type ColorThemeMeta,
} from "@/lib/colorThemes";

type ColorThemeContextValue = {
  colorTheme: ColorThemeId;
  setColorTheme: (next: ColorThemeId) => void;
  themes: readonly ColorThemeMeta[];
};

const ColorThemeContext = React.createContext<ColorThemeContextValue>({
  colorTheme: DEFAULT_COLOR_THEME,
  setColorTheme: () => {},
  themes: COLOR_THEMES,
});

function ColorThemeProvider({ children }: { children: React.ReactNode }) {
  const [colorTheme, setColorThemeState] = React.useState<ColorThemeId>(DEFAULT_COLOR_THEME);

  React.useEffect(() => {
    const initial = readStoredColorTheme();
    setColorThemeState(initial);
    applyColorThemeToDocument(initial);

    function onStorage(event: StorageEvent) {
      if (event.key !== COLOR_THEME_STORAGE_KEY) return;
      const next = resolveColorTheme(event.newValue);
      setColorThemeState(next);
      applyColorThemeToDocument(next);
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setColorTheme = React.useCallback((next: ColorThemeId) => {
    const resolved = resolveColorTheme(next);
    setColorThemeState(resolved);
    applyColorThemeToDocument(resolved);
    persistColorTheme(resolved);
  }, []);

  const value = React.useMemo(
    () => ({ colorTheme, setColorTheme, themes: COLOR_THEMES }),
    [colorTheme, setColorTheme],
  );

  return (
    <ColorThemeContext.Provider value={value}>
      {children}
    </ColorThemeContext.Provider>
  );
}

export function useColorTheme(): ColorThemeContextValue {
  return React.useContext(ColorThemeContext);
}

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider {...props}>
      <ColorThemeProvider>{children}</ColorThemeProvider>
    </NextThemesProvider>
  );
}
