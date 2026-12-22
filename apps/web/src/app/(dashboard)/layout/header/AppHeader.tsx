"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import { profileLabel, routeLabel } from "@/lib/api";
import { localRuntimeUp } from "@/lib/routeChoice";
import BrandMark from "@/components/shared/BrandMark";

export default function AppHeader() {
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const {
    statusLabel,
    user,
    routing,
    status,
    setSettingsOpen,
    setRoutingOpen,
    setParamsPanelOpen,
  } = useApp();

  const localUp = localRuntimeUp(status);
  const cloudUp = Boolean(status?.cloud.up);
  const onChat = pathname === "/";
  const onUsage = pathname.startsWith("/usage");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  function openRouting() {
    setParamsPanelOpen(false);
    setRoutingOpen(true);
  }

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const healthBad =
    statusLabel === "unreachable" ||
    statusLabel === "down" ||
    statusLabel === "signed out";

  return (
    <header className="w-full bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant px-4 sm:px-6 py-2 flex items-center justify-between gap-3 z-20 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary shrink-0"
          aria-label="Switchboard chat"
        >
          <div className="w-8 h-8 rounded-xl bg-brand-navy text-on-brand-navy flex items-center justify-center shrink-0">
            <BrandMark tone="on-brand" decorative className="h-5 w-5" />
          </div>
          <span className="font-title text-headline-sm text-light-on-surface dark:text-dark-on-surface hidden xs:inline sm:inline">
            Switchboard
          </span>
        </Link>

        <div
          role="status"
          className="hidden md:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              healthBad ? "bg-warning" : "bg-success"
            }`}
            aria-hidden
          />
          <span className="uppercase text-light-on-surface dark:text-dark-on-surface">
            {statusLabel}
          </span>
          <span className="text-light-on-surface-variant" aria-hidden>
            ·
          </span>
          <span className={localUp ? "text-success" : "text-warning"}>
            local
          </span>
          <span className="text-light-on-surface-variant" aria-hidden>
            ·
          </span>
          <span className={cloudUp ? "text-success" : "text-warning"}>
            cloud
          </span>
          <span className="text-light-on-surface-variant" aria-hidden>
            ·
          </span>
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {status?.auth_enabled ? "auth on" : "auth off"}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <nav className="hidden sm:flex items-center gap-1.5">
          <Link
            href="/"
            className={`inline-flex items-center justify-center gap-1 px-3 sm:px-4 py-1 rounded-full border font-label text-label-md transition-colors ${
              onChat
                ? "bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft border-transparent"
                : "bg-light-surface dark:bg-dark-surface border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            }`}
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              chat_bubble_outline
            </span>
            Chat
          </Link>

          <Link
            href="/usage"
            className={`inline-flex items-center justify-center gap-1 px-3 sm:px-4 py-1 rounded-full border font-label text-label-md transition-colors ${
              onUsage
                ? "bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft border-transparent"
                : "bg-light-surface dark:bg-dark-surface border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            }`}
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              bar_chart
            </span>
            Usage
          </Link>
        </nav>

        <button
          type="button"
          onClick={openRouting}
          className="hidden sm:inline-flex items-center justify-center gap-1 px-3 sm:px-4 py-1 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-md"
        >
          <span
            className="material-symbols-outlined text-base text-light-primary dark:text-dark-primary"
            aria-hidden
          >
            tune
          </span>
          <span className="hidden lg:inline">
            {routeLabel(routing.route)} · {profileLabel(routing.profile)}
          </span>
          <span className="lg:hidden">Routing</span>
        </button>

        <button
          type="button"
          aria-label="Toggle color theme"
          className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
          onClick={() =>
            setTheme((prev) => (prev === "light" ? "dark" : "light"))
          }
        >
          <span className="material-symbols-outlined text-base">
            {theme === "dark" ? "light_mode" : "dark_mode"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Account"
          className="hidden sm:inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
        >
          <span className="w-6 h-6 rounded-full bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft flex items-center justify-center font-label text-label-sm">
            {(user?.username || "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="hidden md:inline font-label text-label-md text-light-on-surface dark:text-dark-on-surface max-w-[8rem] truncate">
            {user?.username}
          </span>
        </button>

        <div className="relative sm:hidden" ref={menuRef}>
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-light-outline-variant dark:border-dark-outline-variant"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="material-symbols-outlined text-lg">more_vert</span>
          </button>
          {menuOpen ? (
            <div className="absolute right-0 mt-2 w-52 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface shadow-lg p-2 flex flex-col gap-1 z-40">
              <Link
                href="/"
                className="px-3 py-2 rounded-lg font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => setMenuOpen(false)}
              >
                Chat
              </Link>
              <Link
                href="/usage"
                className="px-3 py-2 rounded-lg font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => setMenuOpen(false)}
              >
                Usage
              </Link>
              <button
                type="button"
                className="text-left px-3 py-2 rounded-lg font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => {
                  setMenuOpen(false);
                  openRouting();
                }}
              >
                Routing
              </button>
              <button
                type="button"
                className="text-left px-3 py-2 rounded-lg font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => {
                  setMenuOpen(false);
                  setTheme((prev) => (prev === "light" ? "dark" : "light"));
                }}
              >
                Toggle theme
              </button>
              <button
                type="button"
                className="text-left px-3 py-2 rounded-lg font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsOpen(true);
                }}
              >
                Account
              </button>
              <p className="px-3 py-1 font-code text-code-sm text-light-on-surface-variant">
                {statusLabel} · local {localUp ? "up" : "down"} · cloud{" "}
                {cloudUp ? "up" : "down"}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
