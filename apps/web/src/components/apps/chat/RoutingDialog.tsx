"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import type { RoutingSettings } from "@/lib/api";
import RoutingControls from "./RoutingControls";

function StatusPill({ up, label }: { up: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label text-label-sm ${
        up
          ? "bg-success-container text-on-success-container"
          : "bg-warning-container text-on-warning-container"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${up ? "bg-success" : "bg-warning"}`}
      />
      {label}
    </span>
  );
}

export default function RoutingDialog() {
  const { routingOpen, setRoutingOpen, routing, saveRouting, status } =
    useApp();
  const [draft, setDraft] = useState<RoutingSettings>(routing);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const descId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!routingOpen) {
      previousFocus.current?.focus();
      previousFocus.current = null;
      return;
    }
    previousFocus.current = document.activeElement as HTMLElement | null;
    setDraft(routing);
    setError(null);
    formRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setRoutingOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [routingOpen, routing, setRoutingOpen]);

  if (!routingOpen) return null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await saveRouting(draft);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setRoutingOpen(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setRoutingOpen(false);
      }}
    >
      <form
        ref={formRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onSubmit={onSubmit}
        className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-xl text-light-on-surface dark:text-dark-on-surface"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface">
          <div>
            <h2 id={titleId} className="font-title text-headline-sm">
              Routing settings
            </h2>
            <p
              id={descId}
              className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1"
            >
              Choose Auto, a local runtime, or cloud. Saved for your account and
              applied to every message.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close routing"
            className="inline-flex w-8 h-8 items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            onClick={() => setRoutingOpen(false)}
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </header>

        <div className="p-6 flex flex-col gap-5">
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                  Ollama
                </span>
                <StatusPill
                  up={Boolean(status?.ollama.up)}
                  label={status?.ollama.up ? "Online" : "Offline"}
                />
              </div>
              <span className="font-code text-code-md">
                {status?.ollama.model || "unavailable"}
              </span>
            </div>
            <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                  Unsloth
                </span>
                <StatusPill
                  up={Boolean(status?.unsloth?.up)}
                  label={status?.unsloth?.up ? "Online" : "Offline"}
                />
              </div>
              <span className="font-code text-code-md">
                {status?.unsloth?.model || "unavailable"}
              </span>
            </div>
            <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                  Cloud model
                </span>
                <StatusPill
                  up={Boolean(status?.cloud.up)}
                  label={
                    !status?.cloud.configured
                      ? "Not configured"
                      : status.cloud.up
                        ? "Online"
                        : "Offline"
                  }
                />
              </div>
              <span className="font-code text-code-md">
                {status?.cloud.model || "unavailable"}
              </span>
            </div>
          </section>

          <RoutingControls
            value={draft}
            busy={busy}
            layout="dialog"
            onChange={setDraft}
          />

          {error ? (
            <p
              className="rounded-full bg-light-error-container px-4 py-2 font-body text-body-sm text-light-error"
              role="alert"
            >
              {error}
            </p>
          ) : null}
        </div>

        <footer className="sticky bottom-0 flex items-center justify-end gap-2 px-6 py-4 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface">
          <button
            type="button"
            className="px-4 py-2 rounded-full font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            onClick={() => setRoutingOpen(false)}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-lg hover:bg-light-primary dark:hover:bg-dark-primary disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save routing"}
          </button>
        </footer>
      </form>
    </div>
  );
}
