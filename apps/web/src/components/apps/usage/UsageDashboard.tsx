"use client";

import Link from "next/link";
import { useApp } from "@/context/AppContext";
import { profileLabel, routeLabel } from "@/lib/api";

function StatCard({
  label,
  value,
  caption,
  captionTone = "muted",
}: {
  label: string;
  value: string;
  caption: string;
  captionTone?: "muted" | "success";
}) {
  return (
    <div className="p-4 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex flex-col gap-1 min-h-[120px]">
      <span className="font-label text-label-sm uppercase text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {label}
      </span>
      <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
        {value}
      </span>
      <span
        className={`font-body text-body-sm mt-auto tabular-nums ${
          captionTone === "success"
            ? "text-success"
            : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
        }`}
      >
        {caption}
      </span>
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

  if (!user) {
    return (
      <section className="flex-1 min-h-0 bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant rounded-xl shadow-sm p-6 flex flex-col gap-4 items-start">
        <h1 className="font-headline text-headline-md">Usage</h1>
        <p className="font-body text-body-md text-light-on-surface-variant">
          Sign in to see routing and latency across local and cloud.
        </p>
      </section>
    );
  }

  const routeEntries = Object.entries(metrics?.by_route || {}).sort(
    (a, b) => b[1] - a[1],
  );
  const localCount = metrics?.by_route?.ollama ?? metrics?.by_route?.local ?? 0;
  const cloudCount = metrics?.by_route?.cloud ?? 0;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant rounded-xl shadow-sm p-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant dark:border-dark-outline-variant pb-4">
        <div>
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Switchboard Local &amp; Cloud Usage
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Real-time token routing across local GPU nodes and cloud endpoints.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRoutingOpen(true)}
            className="px-4 py-2 rounded-full border border-light-outline-variant font-label text-label-lg hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
          >
            Routing
          </button>
          <button
            type="button"
            onClick={() => void refreshMeta()}
            className="px-4 py-2 rounded-full border border-light-outline-variant font-label text-label-lg hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
          >
            Refresh
          </button>
          <Link
            href="/"
            className="px-4 py-2 rounded-full bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft font-label text-label-lg"
          >
            Return to Chat
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        <StatCard
          label="Local Requests"
          value={String(localCount || Math.round((metrics?.requests ?? 0) * ((metrics?.local_pct ?? 0) / 100)))}
          caption={
            status?.ollama.up
              ? `Zero external egress · ${status.ollama.model}`
              : "Local host offline"
          }
          captionTone={status?.ollama.up ? "success" : "muted"}
        />
        <StatCard
          label="Cloud API Requests"
          value={String(cloudCount || Math.round((metrics?.requests ?? 0) * ((metrics?.cloud_pct ?? 0) / 100)))}
          caption={`${(metrics?.cloud_pct ?? 0).toFixed(0)}% of ${metrics?.requests ?? 0} total`}
        />
        <StatCard
          label="Median Local Latency"
          value={
            metrics?.latency_p50_ms != null
              ? `${metrics.latency_p50_ms.toFixed(0)} ms`
              : "—"
          }
          caption={
            metrics?.latency_p95_ms != null
              ? `p95 ${metrics.latency_p95_ms.toFixed(0)} ms · ${status?.ollama.model || "local"}`
              : status
                ? `ollama ${status.ollama.up ? "up" : "down"}`
                : statusLabel
          }
        />
      </div>

      <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <p className="font-label text-label-sm uppercase text-light-on-surface-variant">
            Your routing
          </p>
          <p className="font-title text-title-md mt-1">
            {routeLabel(routing.route)} · {profileLabel(routing.profile)}
          </p>
          <p className="font-code text-code-sm text-light-on-surface-variant mt-1">
            temp {routing.temperature.toFixed(1)} · {routing.max_completion_tokens}{" "}
            tokens
          </p>
        </div>
        <div>
          <p className="font-label text-label-sm uppercase text-light-on-surface-variant">
            Local host
          </p>
          <p className="font-code text-code-md mt-1">
            {status?.ollama.model || "—"}
          </p>
          <p
            className={`font-label text-label-sm mt-1 ${
              status?.ollama.up ? "text-success" : "text-warning"
            }`}
          >
            {status?.ollama.up ? "Online" : "Offline"} · gateway {statusLabel}
          </p>
        </div>
        <div>
          <p className="font-label text-label-sm uppercase text-light-on-surface-variant">
            Cloud host
          </p>
          <p className="font-code text-code-md mt-1">
            {status?.cloud.model || "—"}
          </p>
          <p
            className={`font-label text-label-sm mt-1 ${
              status?.cloud.up ? "text-success" : "text-warning"
            }`}
          >
            {!status?.cloud.configured
              ? "Not configured"
              : status.cloud.up
                ? "Online"
                : "Offline"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant">
          <h3 className="font-title text-title-md mb-3">By route</h3>
          {routeEntries.length > 0 ? (
            <ul className="space-y-2">
              {routeEntries.map(([route, count]) => (
                <li
                  key={route}
                  className="flex items-center justify-between border border-light-outline-variant rounded-xl px-4 py-3"
                >
                  <span className="font-label text-label-md">{route}</span>
                  <span className="font-code text-code-sm text-light-on-surface-variant">
                    {count}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-body text-body-sm text-light-on-surface-variant">
              No route samples yet. Send a chat message to start the counters.
            </p>
          )}
        </div>
        <div className="p-4 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant space-y-3">
          <h3 className="font-title text-title-md">Connection</h3>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Signed in as <span className="font-label">{user.username}</span>.
            Metrics come from the host audit log.
          </p>
          <StatCard
            label="Requests"
            value={String(metrics?.requests ?? 0)}
            caption={`Errors ${((metrics?.error_rate ?? 0) * 100).toFixed(1)}% · ${(metrics?.local_pct ?? 0).toFixed(0)}% local`}
          />
        </div>
      </div>
    </section>
  );
}
