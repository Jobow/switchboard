import * as React from "react";
import { cn } from "@/lib/utils";

type BrandMarkProps = {
  className?: string;
  /**
   * "on-brand": for dark brand-navy tiles (AppRail, hero badge, FullLogo tile).
   *   Primary trunk & lower local lane render crisp white/currentColor;
   *   upper switched cloud lane renders luminous theme accent (var(--color-dark-primary)).
   * "default": for light/dark neutral surfaces (ResponseCard avatar, inline icons).
   *   Primary trunk renders currentColor; upper lane renders var(--color-primary).
   */
  tone?: "default" | "on-brand";
  /**
   * Set decorative=true when paired with visible "Switchboard" wordmark text;
   * otherwise renders role="img" with aria-label="Switchboard".
   */
  decorative?: boolean;
  label?: string;
};

export default function BrandMark({
  className,
  tone = "default",
  decorative = false,
  label = "Switchboard",
}: BrandMarkProps) {
  const accentStroke =
    tone === "on-brand"
      ? "var(--color-dark-primary, #60a5fa)"
      : "var(--color-primary, #0070f3)";
  const pinholeFill =
    tone === "on-brand"
      ? "var(--color-brand-navy, #080840)"
      : "var(--background, #ffffff)";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={cn("shrink-0", className)}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
    >
      {/* Primary incoming trunk & lower local lane */}
      <path
        d="M 10 32 H 24 Q 28 32 30.8 35 L 38.2 43 Q 41 46 45 46 H 53"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Upper switched cloud lane with crisp architectural gap */}
      <path
        d="M 33.5 23.5 L 38.2 19 Q 41 16 45 16 H 53"
        stroke={accentStroke}
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Precision switch pivot & terminal pinholes */}
      <circle cx="24" cy="32" r="2.8" fill={pinholeFill} />
      <circle cx="53" cy="16" r="2.2" fill={pinholeFill} />
      <circle cx="53" cy="46" r="2.2" fill={pinholeFill} />
    </svg>
  );
}
