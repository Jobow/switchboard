"use client";

import { useMemo, useState } from "react";
import type { ThreadSummary } from "@/components/chat/types";
import { Skeleton } from "@/components/ui/skeleton";
import { routeDisplayLabel } from "@/lib/routeChoice";
import { cn } from "@/lib/utils";

type Props = {
  threads: ThreadSummary[];
  activeId: string | null;
  loading?: boolean;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
};

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const delta = Date.now() - then;
  const mins = Math.floor(delta / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1d" : `${days}d`;
}

function routeDotClass(route?: string): string {
  if (route === "ollama" || route === "unsloth" || route === "local") return "bg-success";
  if (route === "cloud") return "bg-light-secondary dark:bg-dark-secondary";
  return "bg-light-primary dark:bg-dark-primary";
}

export default function ThreadSidebar({
  threads,
  activeId,
  loading,
  onNew,
  onSelect,
  onRename,
  onDelete,
}: Props) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [threads, query]);

  return (
    <aside className="h-full min-h-0 flex flex-col gap-2 p-2.5 bg-light-surface/70 dark:bg-dark-surface/50 backdrop-blur-md border-r border-light-outline-variant/70 dark:border-dark-outline-variant/70">
      <button
        type="button"
        onClick={onNew}
        className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-brand-navy text-on-brand-navy font-label text-label-md hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-all duration-200"
      >
        <span className="material-symbols-outlined text-lg" aria-hidden>
          edit_square
        </span>
        New chat
      </button>

      <label className="flex flex-col gap-1 w-full">
        <span className="sr-only">Search threads</span>
        <div className="relative flex items-center">
          <span
            aria-hidden
            className="material-symbols-outlined text-base text-light-outline dark:text-dark-outline absolute left-3 pointer-events-none"
          >
            search
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-light-surface-container-low/80 dark:bg-dark-surface-container-low/80 border border-transparent focus:border-light-outline-variant dark:focus:border-dark-outline-variant font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          />
        </div>
      </label>

      <div className="flex items-center justify-between px-1">
        <span className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Threads
        </span>
        <span className="font-code text-code-sm text-light-on-surface-variant tabular-nums">
          {filtered.length}
        </span>
      </div>

      <ul
        className="flex flex-col gap-0.5 flex-1 overflow-y-auto pr-0.5"
        aria-label="Conversation history"
      >
        {loading ? (
          <>
            <li>
              <Skeleton className="h-12 w-full" />
            </li>
            <li>
              <Skeleton className="h-12 w-full" />
            </li>
            <li>
              <Skeleton className="h-12 w-full" />
            </li>
          </>
        ) : filtered.length === 0 ? (
          <li className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">
            No conversations yet.
          </li>
        ) : (
          filtered.map((thread) => {
            const active = thread.id === activeId;
            return (
              <li key={thread.id} className="group relative sb-rise">
                <button
                  type="button"
                  onClick={() => onSelect(thread.id)}
                  className={cn(
                    "w-full text-left px-2.5 py-2 rounded-lg flex flex-col gap-0.5 transition-all duration-150 pr-12",
                    active
                      ? "bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container/80 dark:hover:bg-dark-surface-container/80",
                  )}
                >
                  <span className="font-label text-label-md truncate block w-full text-light-on-surface dark:text-dark-on-surface">
                    {thread.title}
                  </span>
                  <div className="flex items-center justify-between w-full gap-2">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full shrink-0",
                          routeDotClass(thread.route),
                        )}
                        aria-hidden
                      />
                      <span className="font-label text-label-sm opacity-80 truncate">
                        {routeDisplayLabel(thread.route || "auto")}
                      </span>
                    </span>
                    <span className="font-label text-label-sm opacity-70 shrink-0">
                      {relativeTime(thread.updated_at)}
                    </span>
                  </div>
                </button>
                <div className="absolute right-1 top-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 flex gap-0.5">
                  <button
                    type="button"
                    className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-light-on-surface-variant hover:bg-light-surface dark:hover:bg-dark-surface"
                    aria-label={`Rename ${thread.title}`}
                    onClick={() => onRename(thread.id)}
                  >
                    <span className="material-symbols-outlined text-sm">
                      edit
                    </span>
                  </button>
                  <button
                    type="button"
                    className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-light-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-surface dark:hover:bg-dark-surface"
                    aria-label={`Delete ${thread.title}`}
                    onClick={() => onDelete(thread.id)}
                  >
                    <span className="material-symbols-outlined text-sm">
                      delete_outline
                    </span>
                  </button>
                </div>
              </li>
            );
          })
        )}
      </ul>
    </aside>
  );
}
