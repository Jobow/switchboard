"use client";

import { useMemo, useState } from "react";
import type { ThreadSummary } from "@/components/chat/types";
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
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : `${days}d ago`;
}

function routeDotClass(route?: string): string {
  if (route === "ollama" || route === "local") return "bg-success";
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
    <aside className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b md:border-b-0 md:border-r border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-4 h-full min-h-0">
      <button
        type="button"
        onClick={onNew}
        className="w-full inline-flex items-center justify-center gap-2 px-6 py-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-lg hover:bg-light-primary dark:hover:bg-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-colors"
      >
        <span className="material-symbols-outlined text-lg" aria-hidden>
          add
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
            placeholder="Filter threads..."
            className="w-full pl-9 pr-3 py-2 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus:border-light-primary dark:focus:border-dark-primary focus-visible:ring-2 focus-visible:ring-light-primary"
          />
        </div>
      </label>

      <div className="flex items-center justify-between px-2 pt-1">
        <span className="font-label text-label-sm uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Recent threads
        </span>
        <span className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          {filtered.length}
        </span>
      </div>

      <ul
        className="flex flex-col gap-1 flex-1 overflow-y-auto"
        aria-label="Conversation history"
      >
        {loading ? (
          <li className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">
            Loading…
          </li>
        ) : filtered.length === 0 ? (
          <li className="font-body text-body-sm text-light-on-surface-variant px-2 py-3">
            No conversations yet.
          </li>
        ) : (
          filtered.map((thread) => {
            const active = thread.id === activeId;
            return (
              <li key={thread.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onSelect(thread.id)}
                  className={cn(
                    "w-full text-left px-3 py-2 rounded-md flex flex-col gap-1 transition-colors pr-14",
                    active
                      ? "bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-sm text-light-on-surface dark:text-dark-on-surface"
                      : "bg-transparent border border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container",
                  )}
                >
                  <span className="font-body text-body-sm truncate block w-full text-light-on-surface dark:text-dark-on-surface">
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
                      <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                        {thread.route || "auto"}
                      </span>
                    </span>
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                      {relativeTime(thread.updated_at)}
                    </span>
                  </div>
                </button>
                <div className="absolute right-1.5 top-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex gap-0.5">
                  <button
                    type="button"
                    className="w-6 h-6 inline-flex items-center justify-center rounded-full text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    aria-label={`Rename ${thread.title}`}
                    onClick={() => onRename(thread.id)}
                  >
                    <span className="material-symbols-outlined text-sm">
                      edit
                    </span>
                  </button>
                  <button
                    type="button"
                    className="w-6 h-6 inline-flex items-center justify-center rounded-full text-light-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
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
