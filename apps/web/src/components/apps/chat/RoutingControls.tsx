"use client";

import { useState } from "react";
import {
  profileLabel,
  routeLabel,
  type ProfileChoice,
  type RouteChoice,
  type RoutingSettings,
} from "@/lib/api";
import {
  ADVANCED_MAX_TOKENS,
  applyReplyLength,
  applyRoutingPreset,
  matchRoutingPreset,
  REPLY_LENGTH_OPTIONS,
  replyLengthFromTokens,
  tokensForReplyLength,
  type RoutingPresetId,
} from "@/lib/routingPresets";
import { applyProfileDefaults, markSamplingOverride } from "@/lib/sampling";
import { routeHealth } from "@/lib/routeChoice";
import { useApp } from "@/context/AppContext";

export const AUTO_ROUTE_HINT =
  "Prefer local. Escalate to cloud when the prompt needs it. If every local slot is full, Auto overflows to cloud immediately.";

export const ROUTE_OPTIONS: {
  value: RouteChoice;
  label: string;
  icon: string;
  hint: string;
}[] = [
  {
    value: "auto",
    label: "Auto",
    icon: "hub",
    hint: AUTO_ROUTE_HINT,
  },
  {
    value: "ollama",
    label: "Local · Ollama",
    icon: "dns",
    hint: "Force the Ollama runtime. Uses this host until local slots are full, then may overflow to cloud.",
  },
  {
    value: "unsloth",
    label: "Local · Unsloth",
    icon: "memory",
    hint: "Force the Unsloth runtime. Uses this host until local slots are full, then may overflow to cloud.",
  },
  {
    value: "cloud",
    label: "Cloud",
    icon: "cloud",
    hint: "Send every message to the cloud model.",
  },
];

export const PROFILE_OPTIONS: { value: ProfileChoice; label: string; hint: string }[] =
  [
    { value: "chat", label: "Chat", hint: "Clear answers with room to explain." },
    { value: "code", label: "Code", hint: "Correct, minimal code first." },
    { value: "concise", label: "Concise", hint: "As few words as possible." },
  ];

export const PRESET_OPTIONS: { id: RoutingPresetId; label: string }[] = [
  { id: "balanced", label: "Balanced" },
  { id: "precise", label: "Precise" },
  { id: "creative", label: "Creative" },
];

type Layout = "panel" | "dialog";

type Props = {
  value: RoutingSettings;
  busy?: boolean;
  layout?: Layout;
  onChange: (next: RoutingSettings) => void;
};

export default function RoutingControls({
  value,
  busy = false,
  layout = "panel",
  onChange,
}: Props) {
  const { status } = useApp();
  const liveProfiles = status?.profiles;
  const activeLength = replyLengthFromTokens(value.max_completion_tokens);
  const [advancedOpen, setAdvancedOpen] = useState(
    () =>
      value.max_completion_tokens !==
      tokensForReplyLength(replyLengthFromTokens(value.max_completion_tokens)),
  );
  const activePreset = matchRoutingPreset(value);
  const isDialog = layout === "dialog";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="font-label text-label-sm uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Preset
        </span>
        <div className="grid grid-cols-3 gap-1">
          {PRESET_OPTIONS.map((preset) => {
            const selected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                className={`px-2 py-1.5 rounded-md font-label text-label-sm text-center disabled:opacity-50 ${
                  selected
                    ? "bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft"
                    : "bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                }`}
                onClick={() => onChange(applyRoutingPreset(value, preset.id))}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="font-label text-label-md mb-1">Where it runs</legend>
        {(
          [
            {
              title: "Auto",
              hint: AUTO_ROUTE_HINT,
              routes: ["auto"] as RouteChoice[],
            },
            {
              title: "Local",
              hint: "Uses this host until local slots are full, then may overflow to cloud.",
              routes: ["ollama", "unsloth"] as RouteChoice[],
            },
            {
              title: "Cloud",
              hint: "Leaves this host.",
              routes: ["cloud"] as RouteChoice[],
            },
          ] as const
        ).map((group) => (
          <div key={group.title} className="flex flex-col gap-2">
            <p className="font-label text-label-sm uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {group.title}
              <span className="ml-2 normal-case font-body text-body-sm">
                {group.hint}
              </span>
            </p>
            {ROUTE_OPTIONS.filter((item) => group.routes.includes(item.value)).map(
              (item) => {
                const selected = value.route === item.value;
                const health = routeHealth(status, item.value);
                return (
                  <button
                    key={item.value}
                    type="button"
                    disabled={busy}
                    aria-pressed={selected}
                    aria-label={routeLabel(item.value)}
                    onClick={() => onChange({ ...value, route: item.value })}
                    className={`text-left rounded-lg border px-3 py-2.5 flex gap-3 transition-colors disabled:opacity-50 ${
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
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-lg">
                          {routeLabel(item.value)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-label text-label-sm ${
                            health.up ? "text-success" : "text-warning"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              health.up ? "bg-success" : "bg-warning"
                            }`}
                            aria-hidden
                          />
                          {health.label}
                        </span>
                      </span>
                      <span className="font-body text-body-sm opacity-80">
                        {item.hint}
                      </span>
                    </span>
                  </button>
                );
              },
            )}
          </div>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="font-label text-label-md mb-1">Answer style</legend>
        <div className="grid grid-cols-3 gap-2">
          {PROFILE_OPTIONS.map((item) => {
            const selected = value.profile === item.value;
            return (
              <button
                key={item.value}
                type="button"
                disabled={busy}
                title={item.hint}
                aria-pressed={selected}
                onClick={() =>
                  onChange(
                    applyProfileDefaults(
                      { ...value, profile: item.value },
                      liveProfiles,
                    ),
                  )
                }
                className={`rounded-full px-3 py-2 font-label text-label-md border transition-colors disabled:opacity-50 ${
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
          {PROFILE_OPTIONS.find((item) => item.value === value.profile)?.hint}
        </p>
      </fieldset>

      <div
        className={`flex flex-col gap-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant ${
          isDialog ? "sm:grid sm:grid-cols-2 sm:gap-4" : ""
        }`}
      >
        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Temperature
            </span>
            <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {value.temperature.toFixed(1)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={value.temperature}
            disabled={busy}
            className="w-full accent-light-primary-container"
            onChange={(event) =>
              onChange(
                markSamplingOverride({
                  ...value,
                  temperature: Number(event.target.value),
                }),
              )
            }
          />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Reply length</legend>
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
              aria-hidden
            >
              Reply length
            </span>
            <button
              type="button"
              className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
              onClick={() => setAdvancedOpen((open) => !open)}
            >
              {advancedOpen ? "Hide advanced" : "Advanced"}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {REPLY_LENGTH_OPTIONS.map((item) => {
              const selected = activeLength === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={busy}
                  title={item.hint}
                  aria-pressed={selected}
                  onClick={() => {
                    setAdvancedOpen(false);
                    onChange(applyReplyLength(value, item.id));
                  }}
                  className={`rounded-full px-3 py-2 font-label text-label-md border transition-colors disabled:opacity-50 ${
                    selected
                      ? "border-transparent bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                      : "border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {
              REPLY_LENGTH_OPTIONS.find((item) => item.id === activeLength)
                ?.hint
            }
          </p>
          {advancedOpen ? (
            <label className="flex flex-col gap-1 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Exact token cap
                </span>
                <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {value.max_completion_tokens}
                </span>
              </div>
              <input
                type="range"
                min={32}
                max={ADVANCED_MAX_TOKENS}
                step={32}
                value={Math.min(value.max_completion_tokens, ADVANCED_MAX_TOKENS)}
                disabled={busy}
                className="w-full accent-light-primary-container"
                onChange={(event) =>
                  onChange(
                    markSamplingOverride({
                      ...value,
                      max_completion_tokens: Number(event.target.value),
                    }),
                  )
                }
              />
            </label>
          ) : null}
        </fieldset>
      </div>
    </div>
  );
}
