"use client";

import { useEffect, useRef, useState } from "react";
import { SECTIONS, activeSectionId } from "@/lib/adminRouting";

const SECTION_MARKER = 128;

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
  return activeSectionId(sectionTops(root), SECTION_MARKER) as (typeof SECTIONS)[number][0];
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
      className="sticky top-0 z-20 -mx-1 mb-4 flex flex-wrap gap-1 rounded-xl border border-border/70 bg-lightgray/95 px-1 py-1 backdrop-blur dark:bg-dark/95"
    >
      {SECTIONS.map(([id, label]) => {
        const current = active === id;
        return (
          <button
            key={id}
            type="button"
            aria-current={current ? "true" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              current
                ? "bg-primary text-white"
                : "text-darklink hover:bg-muted/70 hover:text-dark dark:hover:text-white"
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
