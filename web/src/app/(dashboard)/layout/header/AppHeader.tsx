"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useApp } from "@/context/AppContext";
import { profileLabel, routeLabel } from "@/lib/api";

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

  const localUp = Boolean(status?.ollama.up);
  const cloudUp = Boolean(status?.cloud.up);
  const onChat = pathname === "/";
  const onUsage = pathname.startsWith("/usage");

  function openRouting() {
    if (onChat) {
      setParamsPanelOpen(true);
      return;
    }
    setRoutingOpen(true);
  }

  return (
    <header className="w-full bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant px-6 py-2 flex flex-wrap items-center justify-between gap-3 z-20 shrink-0">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary"
          aria-label="Switchboard chat"
        >
          <div className="w-8 h-8 rounded-full bg-brand-navy text-on-brand-navy flex items-center justify-center shrink-0">
            <span className="font-title text-title-md">S</span>
          </div>
          <span className="font-title text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Switchboard
          </span>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">
            team LAN
          </span>
        </Link>

        <div className="hidden md:flex items-center gap-3 px-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
          <span
            role="status"
            className="inline-flex items-center gap-1 text-light-on-surface dark:text-dark-on-surface font-label text-label-sm uppercase"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                statusLabel === "unreachable" || statusLabel === "down"
                  ? "bg-warning"
                  : "bg-success"
              }`}
              aria-hidden
            />
            {statusLabel}
          </span>

          <span
            className="w-px h-3.5 bg-light-outline-variant dark:bg-dark-outline-variant"
            aria-hidden
          />

          <button
            type="button"
            onClick={openRouting}
            className="inline-flex items-center gap-1 text-light-primary dark:text-dark-primary hover:underline font-label text-label-sm"
          >
            <span className="material-symbols-outlined text-sm" aria-hidden>
              alt_route
            </span>
            {routeLabel(routing.route)} · {profileLabel(routing.profile)}
          </button>

          <span
            className="w-px h-3.5 bg-light-outline-variant dark:bg-dark-outline-variant"
            aria-hidden
          />

          <span className="inline-flex items-center gap-1 font-code text-code-sm">
            <span className={localUp ? "text-success" : "text-warning"}>
              local {localUp ? "up" : "down"}
            </span>
            <span className="text-light-on-surface-variant" aria-hidden>
              ·
            </span>
            <span className={cloudUp ? "text-success" : "text-warning"}>
              cloud {cloudUp ? "up" : "down"}
            </span>
          </span>

          <span
            className="w-px h-3.5 bg-light-outline-variant dark:bg-dark-outline-variant"
            aria-hidden
          />

          <span className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {status?.auth_enabled ? "auth on" : "auth off"} · {statusLabel}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Link
          href="/"
          className={`inline-flex items-center justify-center gap-1 px-4 py-1 rounded-full border font-label text-label-md transition-colors ${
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
          className={`inline-flex items-center justify-center gap-1 px-4 py-1 rounded-full border font-label text-label-md transition-colors ${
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

        <button
          type="button"
          onClick={openRouting}
          className="inline-flex items-center justify-center gap-1 px-4 py-1 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-md"
        >
          <span
            className="material-symbols-outlined text-base text-light-primary dark:text-dark-primary"
            aria-hidden
          >
            tune
          </span>
          Routing
        </button>

        <button
          type="button"
          aria-label="Toggle color theme"
          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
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
          className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
        >
          <span className="w-6 h-6 rounded-full bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft flex items-center justify-center font-label text-label-sm">
            {(user?.username || "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="hidden sm:inline font-label text-label-md text-light-on-surface dark:text-dark-on-surface max-w-[8rem] truncate">
            {user?.username}
          </span>
        </button>
      </div>
    </header>
  );
}
