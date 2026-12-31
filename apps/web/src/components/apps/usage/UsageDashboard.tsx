"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/context/AppContext";
import { isOpsRole, profileLabel, routeLabel } from "@/lib/api";
import { routeDisplayLabel } from "@/lib/routeChoice";
import { formatLatency, formatUsd } from "@/lib/formatStats";
import { replyLengthLabel } from "@/lib/routingPresets";
import { usageView } from "@/lib/usageView";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
    <div className="flex flex-col gap-0.5 p-3.5 rounded-2xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs sb-rise">
      <span className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {label}
      </span>
      <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums tracking-tight">
        {value}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={`font-body text-body-sm mt-auto truncate ${
              accent === "ok"
                ? "text-success"
                : accent === "warn"
                  ? "text-warning"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
            }`}
          >
            {hint}
          </span>
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
    </div>
  );
}

function RouteMixBar({
  localCount,
  cloudCount,
  otherCount,
  requests,
  localPct,
  cloudPct,
  otherPct,
}: {
  localCount: number;
  cloudCount: number;
  otherCount: number;
  requests: number;
  localPct: number;
  cloudPct: number;
  otherPct: number;
}) {
  if (requests <= 0) {
    return (
      <p className="font-body text-body-sm text-light-on-surface-variant">
        No route samples yet.
      </p>
    );
  }
  const localWidth = (localCount / requests) * 100;
  const cloudWidth = (cloudCount / requests) * 100;
  const otherWidth = (otherCount / requests) * 100;
  return (
    <div className="flex flex-col gap-4">
      <div
        className="h-3.5 w-full rounded-full overflow-hidden flex bg-light-surface-container dark:bg-dark-surface-container"
        role="img"
        aria-label={`Local ${localPct} percent, cloud ${cloudPct} percent${
          otherCount > 0 ? `, other ${otherPct} percent` : ""
        }`}
      >
        <span className="h-full bg-success transition-all duration-500" style={{ width: `${localWidth}%` }} />
        <span
          className="h-full bg-brand-navy/80 transition-all duration-500"
          style={{ width: `${cloudWidth}%` }}
        />
        {otherCount > 0 ? (
          <span
            className="h-full bg-light-outline dark:bg-dark-outline transition-all duration-500"
            style={{ width: `${otherWidth}%` }}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-5 font-code text-code-sm tabular-nums">
        <span className="inline-flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-success" aria-hidden />
          Local {localCount.toLocaleString()} ({localPct}%)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-brand-navy" aria-hidden />
          Cloud {cloudCount.toLocaleString()} ({cloudPct}%)
        </span>
        {otherCount > 0 ? (
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-light-outline dark:bg-dark-outline" aria-hidden />
            Other {otherCount.toLocaleString()} ({otherPct}%)
          </span>
        ) : null}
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
  const view = usageView(metrics);
  const empty = Boolean(metrics) && view.requests === 0;
  const p50 = formatLatency(metrics?.latency_p50_ms ?? undefined);
  const p95 = formatLatency(metrics?.latency_p95_ms ?? undefined);
  const localP50 = formatLatency(metrics?.local_latency_p50_ms ?? undefined);
  const localP95 = formatLatency(metrics?.local_latency_p95_ms ?? undefined);
  const cloudP50 = formatLatency(metrics?.cloud_latency_p50_ms ?? undefined);
  const cloudP95 = formatLatency(metrics?.cloud_latency_p95_ms ?? undefined);
  const rateHint = `${formatUsd(metrics?.cloud_input_per_million ?? 0.3)} in · ${formatUsd(
    metrics?.cloud_output_per_million ?? 2.5,
  )} out per 1M · est.`;
  const reasonEntries = Object.entries(metrics?.by_reason || {}).filter(
    ([, count]) => count > 0,
  );
  const decisionRows = [
    ["Auto stayed local", view.autoLocal],
    ["Auto went cloud by score", view.autoCloud],
    ["Forced Cloud", view.forcedCloud],
    ["Force cloud retries", view.forceCloudRetries],
    ["Fallback after local error", view.fallbackError],
    ["Fallback after slow first token", view.fallbackTtft],
  ] as const;
  const scoreRows = [
    ["Stayed under the bar", view.autoScoreUnder],
    ["Hit the bar", view.autoScoreHit],
    ["No score signals", view.autoNoSignals],
  ] as const;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="w-full px-5 sm:px-8 pt-5 pb-8 flex flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-light-outline-variant/50 dark:border-dark-outline-variant/50 pb-4">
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

        {!metrics ? (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : null}

        {metrics ? (
        <>
        {empty ? (
          <div className="rounded-2xl border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-8 text-center sb-rise">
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

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Metric
            label="Requests"
            value={view.requests.toLocaleString()}
            hint={`${view.localCount.toLocaleString()} local · ${view.cloudCount.toLocaleString()} cloud`}
          />
          <Metric
            label="Errors"
            value={`${view.errorRatePct}%`}
            hint={`${view.errors.toLocaleString()} failed of ${view.requests.toLocaleString()}`}
            accent={view.errors > 0 ? "warn" : "ok"}
          />
          <Metric
            label="Local / cloud"
            value={`${view.localPct}% / ${view.cloudPct}%`}
            hint={`${view.localCount.toLocaleString()} local · ${view.cloudCount.toLocaleString()} cloud`}
          />
          <Metric
            label="Local"
            value={view.localCount.toLocaleString()}
            hint={
              status?.ollama.up || status?.unsloth?.up
                ? `Ollama ${status.ollama.model} · Unsloth ${status.unsloth?.model || "—"}`
                : "Local host offline"
            }
            accent={status?.ollama.up || status?.unsloth?.up ? "ok" : "warn"}
          />
          <Metric
            label="Cloud"
            value={view.cloudCount.toLocaleString()}
            hint={`${view.cloudPct}% of ${view.requests.toLocaleString()} total`}
          />
          <Metric
            label="Median latency"
            value={p50 ?? "—"}
            hint={
              p95
                ? `overall p95 ${p95} · ${statusLabel}`
                : statusLabel
            }
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
          <Metric
            label="Local wait"
            value={localP50 ?? "—"}
            hint={localP95 ? `p95 ${localP95}` : "No local samples yet"}
          />
          <Metric
            label="Cloud wait"
            value={cloudP50 ?? "—"}
            hint={cloudP95 ? `p95 ${cloudP95}` : "No cloud samples yet"}
          />
          <Metric
            label="Local tokens"
            value={view.localTokens.toLocaleString()}
            hint={`${(metrics?.local_prompt_tokens ?? 0).toLocaleString()} prompt · ${(metrics?.local_completion_tokens ?? 0).toLocaleString()} completion`}
          />
          <Metric
            label="Cloud tokens"
            value={view.cloudTokens.toLocaleString()}
            hint={`${(metrics?.cloud_prompt_tokens ?? 0).toLocaleString()} prompt · ${(metrics?.cloud_completion_tokens ?? 0).toLocaleString()} completion`}
          />
          <Metric
            label="Local billed"
            value={formatUsd(view.localBilledUsd)}
            hint="Host GPU · $0 invoice"
          />
          <Metric
            label="Cloud billed"
            value={formatUsd(view.cloudBilledUsd)}
            hint={rateHint}
          />
          <Metric
            label="Kept local"
            value={formatUsd(view.keptLocalUsd)}
            hint="Local tokens repriced at cloud rates · est."
          />
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <section className="rounded-2xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-4 flex flex-col gap-3 sb-rise">
            <h2 className="font-title text-title-md">Route mix</h2>
            <RouteMixBar
              localCount={view.localCount}
              cloudCount={view.cloudCount}
              otherCount={view.otherCount}
              requests={view.requests}
              localPct={view.localPct}
              cloudPct={view.cloudPct}
              otherPct={view.otherPct}
            />
          </section>
          <section className="rounded-2xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-4 sb-rise">
            <h2 className="font-title text-title-md mb-3">Auto decisions</h2>
            <ul className="space-y-2.5">
              {decisionRows.map(([label, count]) => (
                <li key={label} className="flex items-center justify-between gap-3">
                  <span className="font-label text-label-md">{label}</span>
                  <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                    {count.toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-2xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-4 sb-rise">
            <h2 className="font-title text-title-md mb-3">Auto score</h2>
            <ul className="space-y-2.5 mb-4">
              {scoreRows.map(([label, count]) => (
                <li key={label} className="flex items-center justify-between gap-3">
                  <span className="font-label text-label-md">{label}</span>
                  <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                    {count.toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
            {reasonEntries.length > 0 ? (
              <ul className="space-y-3.5">
                {reasonEntries.map(([reason, count]) => {
                  const max = Math.max(...reasonEntries.map(([, c]) => c), 1);
                  const pct = (count / max) * 100;
                  return (
                    <li key={reason} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-label text-label-md">
                          {reason.replaceAll("_", " ")}
                        </span>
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
                No Auto score reasons yet.
              </p>
            )}
          </section>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-4">
          <section className="rounded-2xl bg-light-surface/90 dark:bg-dark-surface/70 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 p-4 sb-rise">
            <h2 className="font-title text-title-md mb-3">By route</h2>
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

          <section className="rounded-2xl bg-light-surface/90 dark:bg-dark-surface/70 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 p-4 flex flex-col gap-3 sb-rise">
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
              Errors {view.errorRatePct}% of {view.requests.toLocaleString()} requests.
            </p>
          </section>
        </div>
        </>
        ) : null}
      </div>
    </div>
  );
}
