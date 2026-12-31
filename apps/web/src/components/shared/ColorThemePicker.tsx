"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Icon } from "@iconify/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useColorTheme } from "@/components/theme-provider";
import { getColorThemeMeta, type ColorThemeId } from "@/lib/colorThemes";
import { nextRadioIndex } from "@/lib/radioGroupNav";
import { cn } from "@/lib/utils";

type ColorThemePickerProps = {
  /**
   * "rail": compact button matching the Workspace AppRail
   * "icon": icon button matching AuthScreen
   * "inline": embedded swatch grid for the profile page
   */
  variant?: "rail" | "icon" | "inline";
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
};

function ModeButtons() {
  const { theme, setTheme } = useTheme();
  const modes = [
    { id: "light", label: "Light", icon: "solar:sun-linear" },
    { id: "dark", label: "Dark", icon: "solar:moon-linear" },
    { id: "system", label: "Auto", icon: "solar:monitor-linear" },
  ] as const;

  return (
    <div
      className="grid grid-cols-3 gap-1 rounded-xl bg-light-surface-container dark:bg-dark-surface-container p-1"
      role="group"
      aria-label="Color mode"
    >
      {modes.map((m) => {
        const active = (theme || "system") === m.id;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => setTheme(m.id)}
            aria-pressed={active}
            className={cn(
              "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              active
                ? "bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-2xs"
                : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface",
            )}
          >
            <Icon icon={m.icon} height={14} width={14} aria-hidden />
            <span>{m.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function SwatchGrid({
  onSelect,
}: {
  onSelect?: (id: ColorThemeId) => void;
}) {
  const { colorTheme, setColorTheme, themes } = useColorTheme();
  const groupRef = React.useRef<HTMLDivElement>(null);

  function selectTheme(id: ColorThemeId) {
    setColorTheme(id);
    onSelect?.(id);
  }

  function onGroupKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const current = Math.max(
      0,
      themes.findIndex((theme) => theme.id === colorTheme),
    );
    const next = nextRadioIndex(current, event.key, themes.length);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    const theme = themes[next];
    if (!theme) return;
    selectTheme(theme.id);
    const buttons = groupRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="radio"]',
    );
    buttons?.[next]?.focus();
  }

  return (
    <div
      ref={groupRef}
      className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2"
      role="radiogroup"
      aria-label="Color theme"
      onKeyDown={onGroupKeyDown}
    >
      {themes.map((t) => {
        const active = colorTheme === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => selectTheme(t.id)}
            className={cn(
              "flex min-h-10 items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              active
                ? "border-light-primary dark:border-dark-primary bg-light-primary-soft/60 dark:bg-dark-primary-soft/50 text-light-on-surface dark:text-dark-on-surface shadow-2xs"
                : "border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low",
            )}
          >
            <span
              className="relative inline-flex h-6 w-6 shrink-0 overflow-hidden rounded-full ring-1 ring-black/10 dark:ring-white/15"
              aria-hidden
            >
              <span
                className="h-full w-1/2"
                style={{ backgroundColor: t.railSwatch }}
              />
              <span
                className="h-full w-1/2"
                style={{ backgroundColor: t.accentSwatch }}
              />
            </span>
            <span className="min-w-0 flex-1 truncate text-xs font-medium">
              {t.name}
            </span>
            {active ? (
              <Icon
                icon="solar:check-circle-bold"
                height={15}
                width={15}
                className="shrink-0 text-light-primary dark:text-dark-primary"
                aria-hidden
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export default function ColorThemePicker({
  variant = "icon",
  align = "end",
  side = "bottom",
}: ColorThemePickerProps) {
  const { colorTheme } = useColorTheme();
  const activeMeta = getColorThemeMeta(colorTheme);

  if (variant === "inline") {
    return (
      <div className="flex flex-col gap-3">
        <SwatchGrid />
        <ModeButtons />
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === "rail" ? (
          <button
            type="button"
            aria-label={`Color theme: ${activeMeta.name}`}
            title={`Theme · ${activeMeta.name}`}
            className="group relative flex flex-col items-center justify-center gap-1 w-14 h-12 rounded-2xl text-white/70 hover:text-white hover:bg-white/10 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <span
              className="relative inline-flex h-[22px] w-[22px] items-center justify-center rounded-full ring-2 ring-white/35 overflow-hidden"
              aria-hidden
            >
              <span
                className="h-full w-1/2"
                style={{ backgroundColor: activeMeta.accentSwatch }}
              />
              <span
                className="h-full w-1/2"
                style={{ backgroundColor: activeMeta.softSwatch }}
              />
            </span>
            <span className="font-label text-[10px] tracking-wide uppercase opacity-90">
              Theme
            </span>
            <span className="pointer-events-none absolute left-full ml-3 px-2 py-1 rounded-md bg-brand-navy text-on-brand-navy font-label text-label-sm opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 whitespace-nowrap z-50 shadow-lg border border-white/10">
              Theme · {activeMeta.name}
            </span>
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Color theme: ${activeMeta.name}`}
            title={`Color theme · ${activeMeta.name}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/80 bg-background/90 px-2.5 text-xs font-medium text-link dark:text-darklink hover:bg-lightprimary hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <span
              className="inline-flex h-4 w-4 overflow-hidden rounded-full ring-1 ring-black/15 dark:ring-white/20"
              aria-hidden
            >
              <span
                className="h-full w-1/2"
                style={{ backgroundColor: activeMeta.railSwatch }}
              />
              <span
                className="h-full w-1/2"
                style={{ backgroundColor: activeMeta.accentSwatch }}
              />
            </span>
            <span className="hidden sm:inline">{activeMeta.name}</span>
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align={align}
        side={side}
        sideOffset={8}
        className="w-[264px] p-3 rounded-2xl border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-xl"
      >
        <DropdownMenuLabel className="px-0.5 pt-0 pb-2 text-xs font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Color theme
        </DropdownMenuLabel>
        <SwatchGrid />
        <DropdownMenuSeparator className="my-3" />
        <DropdownMenuLabel className="px-0.5 pt-0 pb-1.5 text-xs font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Appearance
        </DropdownMenuLabel>
        <ModeButtons />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
