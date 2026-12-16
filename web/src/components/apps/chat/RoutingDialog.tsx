"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import { useApp } from "@/context/AppContext";
import {
  profileLabel,
  routeLabel,
  type ProfileChoice,
  type RouteChoice,
  type RoutingSettings,
} from "@/lib/api";
import {
  applyRoutingPreset,
  matchRoutingPreset,
  type RoutingPresetId,
} from "@/lib/routingPresets";

const ROUTES: {
  value: RouteChoice;
  icon: string;
  hint: string;
}[] = [
  {
    value: "auto",
    icon: "hub",
    hint: "Prefer LAN. Escalate to cloud when the prompt needs it.",
  },
  {
    value: "ollama",
    icon: "dns",
    hint: "Local model only. Nothing leaves the LAN.",
  },
  {
    value: "cloud",
    icon: "cloud",
    hint: "Send every message to the cloud model.",
  },
];

const PROFILES: { value: ProfileChoice; hint: string }[] = [
  { value: "chat", hint: "Clear answers with room to explain." },
  { value: "code", hint: "Correct, minimal code first." },
  { value: "concise", hint: "As few words as possible." },
];

const PRESETS: { id: RoutingPresetId; label: string }[] = [
  { id: "balanced", label: "Balanced" },
  { id: "precise", label: "Precise" },
  { id: "creative", label: "Creative" },
];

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
  const activePreset = matchRoutingPreset(draft);

  useEffect(() => {
    if (!routingOpen) return;
    setDraft(routing);
    setError(null);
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
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onSubmit={onSubmit}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-xl text-light-on-surface dark:text-dark-on-surface"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface">
          <div>
            <h2 id={titleId} className="font-title text-headline-sm">
              Routing &amp; LAN settings
            </h2>
            <p
              id={descId}
              className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1"
            >
              Saved for your account and applied to every message.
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
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                  Local model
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

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
              Preset
            </span>
            <div className="grid grid-cols-3 gap-1">
              {PRESETS.map((preset) => {
                const selected = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`px-2 py-1.5 rounded-md font-label text-label-sm text-center transition-colors ${
                      selected
                        ? "bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft"
                        : "bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    }`}
                    onClick={() =>
                      setDraft(applyRoutingPreset(draft, preset.id))
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-label text-label-md mb-1">
              Where it runs
            </legend>
            <div className="grid grid-cols-1 gap-2">
              {ROUTES.map((item) => {
                const selected = draft.route === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setDraft({ ...draft, route: item.value })}
                    className={`text-left rounded-lg border px-3 py-3 flex gap-3 transition-colors ${
                      selected
                        ? "border-light-primary bg-light-primary-soft text-light-on-primary-soft dark:border-dark-primary dark:bg-dark-primary-soft dark:text-dark-on-primary-soft"
                        : "border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    }`}
                  >
                    <span
                      className="material-symbols-outlined text-xl shrink-0"
                      aria-hidden
                    >
                      {item.icon}
                    </span>
                    <span>
                      <span className="font-label text-label-lg block">
                        {routeLabel(item.value)}
                      </span>
                      <span className="font-body text-body-sm opacity-80">
                        {item.hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-label text-label-md mb-1">
              Answer style
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {PROFILES.map((item) => {
                const selected = draft.profile === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    title={item.hint}
                    onClick={() => setDraft({ ...draft, profile: item.value })}
                    className={`rounded-full px-3 py-2 font-label text-label-md border transition-colors ${
                      selected
                        ? "border-transparent bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                        : "border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    }`}
                  >
                    {profileLabel(item.value)}
                  </button>
                );
              })}
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {PROFILES.find((item) => item.value === draft.profile)?.hint}
            </p>
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-light-outline-variant dark:border-dark-outline-variant">
            <label className="flex flex-col gap-2 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md">Temperature</span>
                <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                  {draft.temperature.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={draft.temperature}
                onChange={(e) =>
                  setDraft({ ...draft, temperature: Number(e.target.value) })
                }
                className="w-full accent-light-primary-container"
              />
            </label>
            <label className="flex flex-col gap-2 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md">Max tokens</span>
                <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                  {draft.max_completion_tokens}
                </span>
              </div>
              <input
                type="range"
                min={256}
                max={8192}
                step={256}
                value={draft.max_completion_tokens}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    max_completion_tokens: Number(e.target.value),
                  })
                }
                className="w-full accent-light-primary-container"
              />
            </label>
          </div>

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
