"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/context/AppContext";
import { isOpsRole, profileLabel, routeLabel } from "@/lib/api";
import { routeDisplayLabel } from "@/lib/routeChoice";
import { formatLatency } from "@/lib/formatStats";
import { replyLengthLabel } from "@/lib/routingPresets";

function Metric({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint: string;
  accent?: "ok" | "warn";
}) {
  return (
    <div className="flex flex-col gap-1 p-5 rounded-3xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs sb-rise">
      <span className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {label}
      </span>
      <span className="font-headline text-display-md text-light-on-surface dark:text-dark-on-surface tabular-nums tracking-tight">
        {value}
      </span>
      <span
        className={`font-body text-body-sm mt-auto truncate ${
          accent === "ok"
            ? "text-success"
            : accent === "warn"
              ? "text-warning"
              : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
        }`}
        title={hint}
      >
        {hint}
      </span>
    </div>
  );
}

function RouteMixBar({
  localCount,
  cloudCount,
}: {
  localCount: number;
  cloudCount: number;
}) {
  const total = localCount + cloudCount;
  if (total <= 0) {
    return (
      <p className="font-body text-body-sm text-light-on-surface-variant">
        No route samples yet.
      </p>
    );
  }
  const localPct = (localCount / total) * 100;
  const cloudPct = (cloudCount / total) * 100;
  return (
    <div className="flex flex-col gap-4">
      <div
        className="h-3.5 w-full rounded-full overflow-hidden flex bg-light-surface-container dark:bg-dark-surface-container"
        role="img"
        aria-label={`Local ${localPct.toFixed(0)} percent, cloud ${cloudPct.toFixed(0)} percent`}
      >
        <span className="h-full bg-success transition-all duration-500" style={{ width: `${localPct}%` }} />
        <span
          className="h-full bg-brand-navy/80 transition-all duration-500"
          style={{ width: `${cloudPct}%` }}
        />
      </div>
      <div className="flex flex-wrap gap-5 font-code text-code-sm tabular-nums">
        <span className="inline-flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-success" aria-hidden />
          Local {localCount.toLocaleString()} ({localPct.toFixed(0)}%)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-brand-navy" aria-hidden />
          Cloud {cloudCount.toLocaleString()} ({cloudPct.toFixed(0)}%)
        </span>
      </div>
    </div>
  );
}

export default function UsageDashboard() {
  const {
    user,
    metrics,
    status,
    statusLabel,
    routing,
    refreshMeta,
    setRoutingOpen,
  } = useApp();
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (metrics) setRefreshedAt(new Date());
  }, [metrics]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refreshMeta();
    } finally {
      setRefreshing(false);
    }
  }

  if (!user) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-8">
        <p className="font-body text-body-md text-light-on-surface-variant">
          Sign in to see routing and latency.
        </p>
      </div>
    );
  }

  const routeEntries = Object.entries(metrics?.by_route || {}).sort(
    (a, b) => b[1] - a[1],
  );
  const localCount = metrics?.by_route?.ollama ?? metrics?.by_route?.local ?? 0;
  const unslothCount = metrics?.by_route?.unsloth ?? 0;
  const cloudCount = metrics?.by_route?.cloud ?? 0;
  const localTotal = localCount + unslothCount;
  const empty = (metrics?.requests ?? 0) === 0;
  const p50 = formatLatency(metrics?.latency_p50_ms ?? undefined);
  const p95 = formatLatency(metrics?.latency_p95_ms ?? undefined);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-5 sm:px-8 pt-6 pb-10 flex flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-light-outline-variant/50 dark:border-dark-outline-variant/50 pb-5">
          <div className="sb-fade-in">
            <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Workspace
            </p>
            <h1 className="font-headline text-display-md text-light-on-surface dark:text-dark-on-surface tracking-tight">
              Usage
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              {isOpsRole(user.role)
                ? "Local vs cloud mix on this host"
                : "Your local vs cloud mix on this host"}
              {refreshedAt ? ` · Updated ${refreshedAt.toLocaleTimeString()}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRoutingOpen(true)}
              aria-haspopup="dialog"
              className="px-4 py-2 rounded-xl border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface/80 dark:bg-dark-surface/60 font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary/50"
            >
              Routing
            </button>
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={refreshing}
              className="px-4 py-2 rounded-xl border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface/80 dark:bg-dark-surface/60 font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary/50"
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl bg-brand-navy text-on-brand-navy font-label text-label-md hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy/50"
            >
              Open Chat
            </Link>
          </div>
        </header>

        {empty ? (
          <div className="rounded-3xl border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-10 text-center sb-rise">
            <p className="font-headline text-headline-md">No traffic yet</p>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-2">
              {isOpsRole(user.role)
                ? "Send a message in Chat to populate local vs cloud counters."
                : "Send a message in Chat to populate your local vs cloud counters."}
            </p>
            <Link
              href="/"
              className="inline-flex mt-5 px-4 py-2 rounded-xl bg-brand-navy text-on-brand-navy font-label text-label-md hover:brightness-110"
            >
              Go to Chat
            </Link>
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Metric
            label="Local"
            value={localTotal.toLocaleString()}
            hint={
              status?.ollama.up || status?.unsloth?.up
                ? `Ollama ${status.ollama.model} · Unsloth ${status.unsloth?.model || "—"}`
                : "Local host offline"
            }
            accent={status?.ollama.up || status?.unsloth?.up ? "ok" : "warn"}
          />
          <Metric
            label="Cloud"
            value={cloudCount.toLocaleString()}
            hint={`${(metrics?.cloud_pct ?? 0).toFixed(0)}% of ${(metrics?.requests ?? 0).toLocaleString()} total`}
          />
          <Metric
            label="Median latency"
            value={p50 ?? "—"}
            hint={
              p95
                ? `p95 ${p95} · ${statusLabel}`
                : statusLabel
            }
          />
        </div>

        <section className="rounded-3xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-5 sm:p-6 flex flex-col gap-4 sb-rise">
          <h2 className="font-title text-title-md">Route mix</h2>
          <RouteMixBar localCount={localTotal} cloudCount={cloudCount} />
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-4">
          <section className="rounded-3xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-5 sm:p-6 sb-rise">
            <h2 className="font-title text-title-md mb-4">By route</h2>
            {routeEntries.length > 0 ? (
              <ul className="space-y-3.5">
                {routeEntries.map(([route, count]) => {
                  const max = Math.max(...routeEntries.map(([, c]) => c), 1);
                  const pct = (count / max) * 100;
                  return (
                    <li key={route} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-label text-label-md">{routeDisplayLabel(route)}</span>
                        <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                          {count.toLocaleString()}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container overflow-hidden">
                        <span
                          className="block h-full rounded-full bg-brand-navy/75 dark:bg-dark-primary transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                No route samples yet.
              </p>
            )}
          </section>

          <section className="rounded-3xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-5 sm:p-6 flex flex-col gap-4 sb-rise">
            <h2 className="font-title text-title-md">Your session</h2>
            <div>
              <p className="font-label text-label-sm uppercase text-light-on-surface-variant">
                Routing
              </p>
              <p className="font-title text-title-md mt-1">
                {routeLabel(routing.route)} · {profileLabel(routing.profile)}
              </p>
              <p className="font-code text-code-sm text-light-on-surface-variant mt-1">
                temp {routing.temperature.toFixed(1)} ·{" "}
                {replyLengthLabel(routing.max_completion_tokens)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/50">
              <div className="min-w-0">
                <p className="font-label text-label-sm uppercase text-light-on-surface-variant">
                  Local
                </p>
                <p className="font-code text-code-sm mt-1 truncate" title={`Ollama ${status?.ollama.model || "—"} · Unsloth ${status?.unsloth?.model || "—"}`}>
                  Ollama {status?.ollama.model || "—"} · Unsloth {status?.unsloth?.model || "—"}
                </p>
                <p
                  className={`font-label text-label-sm mt-1 inline-flex items-center gap-1.5 ${
                    status?.ollama.up || status?.unsloth?.up ? "text-success" : "text-warning"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${status?.ollama.up || status?.unsloth?.up ? "bg-success" : "bg-warning"}`} aria-hidden />
                  {status?.ollama.up || status?.unsloth?.up ? "Online" : "Offline"}
                </p>
              </div>
              <div className="min-w-0">
                <p className="font-label text-label-sm uppercase text-light-on-surface-variant">
                  Cloud
                </p>
                <p className="font-code text-code-sm mt-1 truncate" title={status?.cloud.model || undefined}>
                  {status?.cloud.model || "—"}
                </p>
                <p
                  className={`font-label text-label-sm mt-1 inline-flex items-center gap-1.5 ${
                    status?.cloud.up ? "text-success" : "text-warning"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${status?.cloud.up ? "bg-success" : "bg-warning"}`} aria-hidden />
                  {!status?.cloud.configured
                    ? "Not set"
                    : status.cloud.up
                      ? "Online"
                      : "Offline"}
                </p>
              </div>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant pt-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
              Signed in as <span className="font-label">{user.username}</span>.{" "}
              Errors {((metrics?.error_rate ?? 0) * 100).toFixed(1)}% of{" "}
              {(metrics?.requests ?? 0).toLocaleString()} requests.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
