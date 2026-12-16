"use client";

import { useEffect, useRef, useState } from "react";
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
  resetRoutingSampling,
  type RoutingPresetId,
} from "@/lib/routingPresets";
import { useToast } from "@/context/ToastContext";

const ROUTES: { value: RouteChoice; label: string }[] = [
  { value: "auto", label: "Auto (local+cloud)" },
  { value: "ollama", label: "Local (LAN)" },
  { value: "cloud", label: "Cloud" },
];

const PROFILES: { value: ProfileChoice; label: string }[] = [
  { value: "chat", label: "Chat" },
  { value: "code", label: "Code" },
  { value: "concise", label: "Concise" },
];

const PRESETS: { id: RoutingPresetId; label: string }[] = [
  { id: "balanced", label: "Balanced" },
  { id: "precise", label: "Precise" },
  { id: "creative", label: "Creative" },
];

type Props = {
  onClose: () => void;
  className?: string;
};

export default function ModelParametersPanel({ onClose, className = "" }: Props) {
  const { routing, saveRouting } = useApp();
  const { showToast } = useToast();
  const [draft, setDraft] = useState<RoutingSettings>(routing);
  const [busy, setBusy] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDraft(routing);
  }, [routing]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const activePreset = matchRoutingPreset(draft);

  async function persist(next: RoutingSettings, toastMsg?: string) {
    setDraft(next);
    setBusy(true);
    const result = await saveRouting(next);
    setBusy(false);
    if (!result.ok) {
      showToast(result.message);
      setDraft(routing);
      return;
    }
    if (toastMsg) showToast(toastMsg);
  }

  function persistSampling(next: RoutingSettings) {
    setDraft(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void persist(next);
    }, 250);
  }

  return (
    <aside
      aria-label="Model settings and parameters"
      className={`bg-light-surface-container-low dark:bg-dark-surface-container-low border-t xl:border-t-0 xl:border-l border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-4 min-h-0 overflow-y-auto ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
          Model &amp; Parameters
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            className="px-2 py-1 rounded-full text-light-primary dark:text-dark-primary hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm disabled:opacity-50"
            onClick={() =>
              void persist(resetRoutingSampling(draft), "Parameters reset")
            }
          >
            Reset
          </button>
          <button
            type="button"
            aria-label="Close parameters panel"
            className="w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            onClick={onClose}
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              close
            </span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="font-label text-label-sm uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Preset
        </span>
        <div className="grid grid-cols-3 gap-1">
          {PRESETS.map((preset) => {
            const selected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                className={`px-2 py-1 rounded-md font-label text-label-sm text-center disabled:opacity-50 ${
                  selected
                    ? "bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft"
                    : "bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                }`}
                onClick={() =>
                  void persist(
                    applyRoutingPreset(draft, preset.id),
                    `Preset: ${preset.label}`,
                  )
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            Model routing
          </span>
          <select
            value={draft.route}
            disabled={busy}
            className="w-full px-3 py-1.5 rounded-md bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-code text-code-sm focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            onChange={(event) => {
              const route = event.target.value as RouteChoice;
              void persist(
                { ...draft, route },
                `Routing: ${routeLabel(route)}`,
              );
            }}
          >
            {ROUTES.map((route) => (
              <option key={route.value} value={route.value}>
                {route.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            Answer style
          </span>
          <select
            value={draft.profile}
            disabled={busy}
            className="w-full px-3 py-1.5 rounded-md bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            onChange={(event) => {
              const profile = event.target.value as ProfileChoice;
              void persist(
                { ...draft, profile },
                `Mode: ${profileLabel(profile)}`,
              );
            }}
          >
            {PROFILES.map((profile) => (
              <option key={profile.value} value={profile.value}>
                {profile.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Temperature
            </span>
            <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {draft.temperature.toFixed(1)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={draft.temperature}
            disabled={busy}
            className="w-full accent-light-primary-container"
            onChange={(event) => {
              const temperature = Number(event.target.value);
              persistSampling({ ...draft, temperature });
            }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Max tokens
            </span>
            <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {draft.max_completion_tokens}
            </span>
          </div>
          <input
            type="range"
            min={256}
            max={8192}
            step={256}
            value={draft.max_completion_tokens}
            disabled={busy}
            className="w-full accent-light-primary-container"
            onChange={(event) => {
              const max_completion_tokens = Number(event.target.value);
              persistSampling({ ...draft, max_completion_tokens });
            }}
          />
        </label>
      </div>
    </aside>
  );
}
