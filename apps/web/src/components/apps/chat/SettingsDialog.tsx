"use client";

import { useEffect, useId } from "react";
import { useApp } from "@/context/AppContext";
import { profileLabel, routeLabel } from "@/lib/api";
import { replyLengthLabel } from "@/lib/routingPresets";
import ColorThemePicker from "@/components/shared/ColorThemePicker";

function Row({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "ok" | "warn";
}) {
  const toneClass =
    tone === "ok"
      ? "text-success"
      : tone === "warn"
        ? "text-warning"
        : "text-light-on-surface dark:text-dark-on-surface";
  return (
    <div className="flex items-start justify-between gap-3 py-2 border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60 last:border-0">
      <span className="font-label text-label-md text-light-on-surface-variant">
        {label}
      </span>
      <span className={`font-code text-code-sm text-right ${toneClass}`}>
        {value}
      </span>
    </div>
  );
}

export default function SettingsDialog() {
  const {
    user,
    status,
    metrics,
    routing,
    settingsOpen,
    setSettingsOpen,
    setParamsPanelOpen,
    setRoutingOpen,
    refreshMeta,
    logout,
  } = useApp();
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!settingsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setSettingsOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, setSettingsOpen]);

  if (!settingsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setSettingsOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="w-full max-w-lg rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-xl overflow-hidden text-light-on-surface dark:text-dark-on-surface"
      >
        <header className="flex items-start justify-between gap-3 px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div>
            <h2 id={titleId} className="font-title text-headline-sm">
              Account &amp; session
            </h2>
            <p
              id={descId}
              className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1"
            >
              Signed in as{" "}
              <span className="font-label">{user?.username}</span>. Manage
              routing and host status for this session.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            onClick={() => setSettingsOpen(false)}
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </button>
        </header>

        <div className="p-6 flex flex-col gap-4 max-h-[70vh] overflow-y-auto">
          <div className="flex items-center gap-3 p-3 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-light-primary-soft text-light-on-primary-soft font-headline">
              {(user?.username || "?").slice(0, 1).toUpperCase()}
            </span>
            <div>
              <p className="font-label text-label-lg">{user?.username}</p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Local session
              </p>
            </div>
          </div>

          <section className="flex flex-col gap-2.5">
            <h3 className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
              Appearance &amp; color theme
            </h3>
            <ColorThemePicker variant="inline" />
          </section>

          <section className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-title text-title-md">Saved routing</h3>
              <button
                type="button"
                className="font-label text-label-sm text-light-primary dark:text-dark-primary"
                onClick={() => {
                  setSettingsOpen(false);
                  setParamsPanelOpen(false);
                  setRoutingOpen(true);
                }}
              >
                Edit
              </button>
            </div>
            <Row label="Where it runs" value={routeLabel(routing.route)} />
            <Row label="Answer style" value={profileLabel(routing.profile)} />
            <Row
              label="Sampling"
              value={`temp ${routing.temperature.toFixed(1)} · ${replyLengthLabel(routing.max_completion_tokens)}`}
            />
          </section>

          <section className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-title text-title-md">Host status</h3>
              <button
                type="button"
                className="font-label text-label-sm text-light-primary dark:text-dark-primary"
                onClick={() => void refreshMeta()}
              >
                Refresh
              </button>
            </div>
            {status ? (
              <>
                <Row
                  label="Ollama"
                  value={`${status.ollama.model} · ${status.ollama.up ? "up" : "down"}`}
                  tone={status.ollama.up ? "ok" : "warn"}
                />
                <Row
                  label="Unsloth"
                  value={`${status.unsloth?.model || "unsloth"} · ${status.unsloth?.up ? "up" : "down"}`}
                  tone={status.unsloth?.up ? "ok" : "warn"}
                />
                <Row
                  label="Cloud"
                  value={`${status.cloud.model} · ${
                    !status.cloud.configured
                      ? "not configured"
                      : status.cloud.up
                        ? "up"
                        : "down"
                  }`}
                  tone={status.cloud.up ? "ok" : "warn"}
                />
              </>
            ) : (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Status is unavailable.
              </p>
            )}
            {metrics ? (
              <Row
                label="Usage"
                value={`${metrics.requests} req · ${(metrics.error_rate * 100).toFixed(1)}% errors`}
              />
            ) : null}
          </section>

          <p className="font-body text-body-sm text-light-on-surface-variant">
            This browser uses an HttpOnly session cookie after sign-in.
            API scripts and curl clients use a bearer token from{" "}
            <span className="font-code text-code-sm">SWITCHBOARD_API_TOKENS</span>{" "}
            instead — not your password. The cloud API key stays on the server.
          </p>
        </div>

        <footer className="flex items-center justify-end gap-2 px-6 py-4 border-t border-light-outline-variant dark:border-dark-outline-variant">
          <button
            type="button"
            className="px-4 py-2 rounded-full font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            onClick={() => setSettingsOpen(false)}
          >
            Close
          </button>
          <button
            type="button"
            className="px-5 py-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:bg-light-primary dark:hover:bg-dark-primary font-label text-label-lg"
            onClick={() => void logout()}
          >
            Sign out
          </button>
        </footer>
      </div>
    </div>
  );
}
