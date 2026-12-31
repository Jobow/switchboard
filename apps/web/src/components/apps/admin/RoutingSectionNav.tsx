"use client";

import { useEffect, useRef, useState } from "react";
import { SECTIONS, activeSectionId } from "@/lib/adminRouting";

function sectionMarker() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--admin-header-h");
  const header = Number.parseInt(raw, 10);
  return Number.isFinite(header) ? header + 48 : 160;
}

function findScrollParent(node: HTMLElement | null): HTMLElement | null {
  let current = node?.parentElement ?? null;
  while (current) {
    const overflowY = getComputedStyle(current).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return current;
    current = current.parentElement;
  }
  return null;
}

function sectionTops(root: HTMLElement | null) {
  const rootTop = root?.getBoundingClientRect().top ?? 0;
  return SECTIONS.map(([id]) => {
    const el = document.getElementById(id);
    return {
      id,
      top: el ? el.getBoundingClientRect().top - rootTop : Number.POSITIVE_INFINITY,
    };
  });
}

function readActive(root: HTMLElement | null): (typeof SECTIONS)[number][0] {
  return activeSectionId(sectionTops(root), sectionMarker()) as (typeof SECTIONS)[number][0];
}

export default function RoutingSectionNav() {
  const [active, setActive] = useState<(typeof SECTIONS)[number][0]>("strategy");
  const pinned = useRef<(typeof SECTIONS)[number][0] | null>(null);

  useEffect(() => {
    const first = document.getElementById(SECTIONS[0][0]);
    const root = findScrollParent(first);
    const target: HTMLElement | Window = root ?? window;
    const update = () => {
      const next = readActive(root);
      const hold = pinned.current;
      if (hold) {
        const tops = Object.fromEntries(sectionTops(root).map((section) => [section.id, section.top]));
        if (Math.abs((tops[hold] ?? 0) - (tops[next] ?? 0)) < 2) {
          setActive(hold);
          return;
        }
        pinned.current = null;
      }
      setActive(next);
    };
    update();
    target.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      target.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <nav
      aria-label="Routing sections"
      className="sticky top-[var(--admin-header-h,9rem)] z-10 flex flex-wrap gap-3 border-b border-light-outline-variant/50 dark:border-dark-outline-variant/50 bg-[color-mix(in_oklab,var(--color-light-background)_88%,transparent)] dark:bg-[color-mix(in_oklab,var(--color-dark-background)_88%,transparent)] py-2 backdrop-blur-md"
    >
      {SECTIONS.map(([id, label]) => {
        const current = active === id;
        return (
          <button
            key={id}
            type="button"
            aria-current={current ? "location" : undefined}
            className={`rounded-md px-1 py-1 text-sm font-medium transition-colors ${
              current
                ? "text-light-primary dark:text-dark-primary underline underline-offset-4"
                : "text-darklink hover:text-dark dark:hover:text-white"
            }`}
            onClick={() => {
              pinned.current = id;
              setActive(id);
              document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            {label}
          </button>
        );
      })}
    </nav>
  );
}
