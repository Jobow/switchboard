"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import AdminPageHeader from "./layout/AdminPageHeader";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { apiFetch, isAdminRole, type AccountUser } from "@/lib/api";
import { localRuntimeUp } from "@/lib/routeChoice";
import { formatLatency } from "@/lib/formatStats";
import {
  ollamaParallelLabel,
  slotCountLabel,
  slotMismatchMessage,
} from "@/lib/hostConcurrency";
import { usageView } from "@/lib/usageView";
import { useApp } from "@/context/AppContext";

function StripMetric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface/90 dark:bg-dark-surface/70 px-3.5 py-3">
      <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {label}
      </p>
      <p className="mt-1 font-headline text-headline-md tabular-nums text-light-on-surface dark:text-dark-on-surface truncate">
        {value}
      </p>
      {hint ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <p className="mt-0.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {hint}
            </p>
          </TooltipTrigger>
          <TooltipContent>{hint}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

export default function AdminOverviewPage() {
  const { token, user, status, metrics, statusLabel, refreshMeta } = useApp();
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [routingSource, setRoutingSource] = useState<string>("—");
  const [hostSource, setHostSource] = useState<string>("—");
  const [localSlots, setLocalSlots] = useState<number | undefined>(undefined);
  const [localInUse, setLocalInUse] = useState<number | undefined>(undefined);
  const [cloudSlots, setCloudSlots] = useState<number | undefined>(undefined);
  const [cloudInUse, setCloudInUse] = useState<number | undefined>(undefined);
  const [ollamaParallel, setOllamaParallel] = useState<number | null>(null);
  const [overflowOn, setOverflowOn] = useState<boolean | null>(null);
  const [hostReady, setHostReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [ready, setReady] = useState(false);
  const loadSeq = useRef(0);
  const canAdmin = isAdminRole(user?.role);

  const load = useCallback(async () => {
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    try {
      const [usersRes, routingRes, hostRes] = await Promise.all([
        apiFetch("/admin/users", token),
        apiFetch("/admin/routing", token),
        apiFetch("/admin/host", token),
      ]);
      if (seq !== loadSeq.current) return;
      if (usersRes.ok) {
        const body = await usersRes.json();
        if (seq !== loadSeq.current) return;
        setUsers((body.data || []) as AccountUser[]);
      }
      if (routingRes.ok) {
        const body = await routingRes.json();
        if (seq !== loadSeq.current) return;
        setRoutingSource(String(body.data?.source || "toml"));
      }
      if (hostRes.ok) {
        const body = await hostRes.json();
        if (seq !== loadSeq.current) return;
        setHostSource(String(body.data?.source || "toml"));
        const live = body.data?.live || {};
        const concurrency = body.data?.concurrency || {};
        const liveLocal = Number(live.local_inflight);
        const liveCloud = Number(live.cloud_inflight);
        setLocalSlots(Number.isFinite(liveLocal) ? liveLocal : undefined);
        setLocalInUse(
          Number.isFinite(Number(live.local_in_use))
            ? Number(live.local_in_use)
            : undefined,
        );
        setCloudSlots(Number.isFinite(liveCloud) ? liveCloud : undefined);
        setCloudInUse(
          Number.isFinite(Number(live.cloud_in_use))
            ? Number(live.cloud_in_use)
            : undefined,
        );
        const parallel = live.ollama_num_parallel;
        setOllamaParallel(
          parallel == null || !Number.isFinite(Number(parallel))
            ? null
            : Number(parallel),
        );
        setOverflowOn(
          typeof concurrency.auto_overflow_when_busy === "boolean"
            ? concurrency.auto_overflow_when_busy
            : null,
        );
        setHostReady(true);
      } else {
        setHostReady(false);
      }
      setReady(true);
    } catch {
      if (seq !== loadSeq.current) return;
      setReady(true);
      setHostReady(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
      void refreshMeta();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load, refreshMeta]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([load(), refreshMeta()]);
    } finally {
      setRefreshing(false);
    }
  }

  const activeUsers = users.filter((u) => u.is_active !== false).length;
  const adminCount = users.filter((u) => u.role === "admin").length;
  const localUp = localRuntimeUp(status);
  const unslothUp = Boolean(status?.unsloth?.up);
  const cloudUp = Boolean(status?.cloud.up);
  const p50 = formatLatency(metrics?.latency_p50_ms ?? undefined);
  const mix = usageView(metrics);
  const healthyApi =
    statusLabel === "ok" ||
    statusLabel === "ready" ||
    statusLabel.includes("local") ||
    statusLabel.includes("cloud");

  return (
    <div className="flex flex-col gap-4">
      <AdminPageHeader
        title="Overview"
        subtitle={`Accounts, routing, and host limits. Signed in as ${user?.username ?? "—"}.`}
        actions={
          <>
            <Badge variant={healthyApi ? "lightSuccess" : "lightWarning"}>
              API · {statusLabel}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-xl"
              disabled={refreshing}
              onClick={() => void onRefresh()}
            >
              <Icon
                icon="solar:refresh-linear"
                height={16}
                className={refreshing ? "animate-spin" : ""}
              />
              Refresh
            </Button>
          </>
        }
      />

      <section aria-labelledby="admin-status-heading" className="flex flex-col gap-2">
        <h2 id="admin-status-heading" className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
          Host status
        </h2>
        {!ready ? (
          <div className="grid gap-3 grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : (
        <div className="grid gap-3 grid-cols-2 xl:grid-cols-4">
          <StripMetric
            label="Users"
            value={users.length.toLocaleString()}
            hint={`${activeUsers} active · ${adminCount} admin`}
          />
          <StripMetric
            label="Local"
            value={localUp ? "Up" : "Down"}
            hint={`Ollama ${status?.ollama.up ? "up" : "down"} · Unsloth ${
              unslothUp ? "up" : "down"
            }`}
          />
          <StripMetric
            label="Cloud"
            value={
              !status?.cloud.configured ? "Not set" : cloudUp ? "Up" : "Down"
            }
            hint={status?.cloud.model || "—"}
          />
          <StripMetric
            label="Requests"
            value={(metrics?.requests ?? 0).toLocaleString()}
            hint={
              metrics
                ? `${Math.round((metrics.error_rate || 0) * 100)}% errors · p50 ${p50 ?? "—"}`
                : "No metrics yet"
            }
          />
        </div>
        )}
        {!ready || !hostReady ? (
          <div className="grid gap-3 grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : (
        <div className="grid gap-3 grid-cols-2 xl:grid-cols-4" aria-live="polite">
          <StripMetric
            label="Local slots"
            value={slotCountLabel(localInUse, localSlots)}
            hint="Chats using the local GPU right now"
          />
          <StripMetric
            label="Cloud slots"
            value={slotCountLabel(cloudInUse, cloudSlots)}
            hint="Cloud requests in flight right now"
          />
          <StripMetric
            label="Ollama parallel"
            value={ollamaParallelLabel(ollamaParallel)}
            hint="Host OLLAMA_NUM_PARALLEL reported to the API"
          />
          <StripMetric
            label="Overflow"
            value={overflowOn == null ? "Unknown" : overflowOn ? "On" : "Off"}
            hint={
              overflowOn == null
                ? "Host overflow setting is not loaded"
                : overflowOn
                  ? "Full local pool sends the next turn to cloud"
                  : "Extra local turns wait for a free slot"
            }
          />
        </div>
        )}
        {hostReady && slotMismatchMessage(localSlots, ollamaParallel) ? (
          <p className="text-xs text-warning">
            {slotMismatchMessage(localSlots, ollamaParallel)}
          </p>
        ) : null}
      </section>

      {!ready ? (
        <div className="grid gap-3 grid-cols-1 xl:grid-cols-3">
          <Skeleton className="h-56 xl:col-span-2" />
          <Skeleton className="h-56" />
        </div>
      ) : (
      <div className="grid gap-3 grid-cols-1 xl:grid-cols-3">
        <CardBox className="xl:col-span-2">
          <h2 className="font-title text-title-md">Activity</h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 mb-3 tabular-nums">
            Local {mix.localPct}% · Cloud {mix.cloudPct}%
            {mix.otherCount > 0 ? ` · Other ${mix.otherPct}%` : ""}
          </p>
          {mix.requests > 0 ? (
            <div
              className="h-3 w-full rounded-full overflow-hidden flex bg-light-surface-container dark:bg-dark-surface-container"
              role="img"
              aria-label={`Local ${mix.localPct} percent, cloud ${mix.cloudPct} percent`}
            >
              <span
                className="h-full bg-success"
                style={{ width: `${(mix.localCount / mix.requests) * 100}%` }}
              />
              <span
                className="h-full bg-brand-navy"
                style={{ width: `${(mix.cloudCount / mix.requests) * 100}%` }}
              />
              {mix.otherCount > 0 ? (
                <span
                  className="h-full bg-light-outline dark:bg-dark-outline"
                  style={{ width: `${(mix.otherCount / mix.requests) * 100}%` }}
                />
              ) : null}
            </div>
          ) : (
            <p className="font-body text-body-sm text-light-on-surface-variant">
              No route samples yet.
            </p>
          )}
          {(metrics?.by_user || []).length > 0 ? (
            <div className="mt-4 pt-3 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
              <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant mb-2">
                Top accounts
              </p>
              <ul className="divide-y divide-light-outline-variant/50 dark:divide-dark-outline-variant/50">
                {(metrics?.by_user || []).slice(0, 5).map((row) => (
                  <li
                    key={row.user_id}
                    className="flex items-center justify-between py-2 text-sm"
                  >
                    <Link
                      href={`/admin/usage?user=${encodeURIComponent(row.user_id)}`}
                      className="font-medium text-light-primary dark:text-dark-primary hover:underline"
                    >
                      {row.username}
                    </Link>
                    <span className="text-light-on-surface-variant tabular-nums">
                      {row.requests.toLocaleString()} requests · {row.errors.toLocaleString()} errors
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardBox>

        <CardBox>
          <h2 className="font-title text-title-md">Configuration</h2>
          <div className="mt-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Routing</span>
              <Badge variant="lightInfo">{routingSource}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Host</span>
              <Badge variant="lightInfo">{hostSource}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Local slots</span>
              <span className="font-code text-code-sm">{localSlots ?? "—"}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Ollama parallel</span>
              <span className="font-code text-code-sm">{ollamaParallelLabel(ollamaParallel)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Local first</span>
              <Badge variant={status?.local_first ? "lightSuccess" : "lightSecondary"}>
                {status?.local_first ? "on" : "off"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Ollama</span>
              <span className="font-code text-code-sm truncate max-w-[150px]">
                {status?.ollama.detail || (status?.ollama.up ? "ok" : "down")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Unsloth</span>
              <span className="font-code text-code-sm truncate max-w-[150px]">
                {status?.unsloth?.detail || (unslothUp ? "ok" : "down")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant">Cloud</span>
              <span className="font-code text-code-sm truncate max-w-[150px]">
                {status?.cloud.detail ||
                  (!status?.cloud.configured ? "not set" : cloudUp ? "ok" : "down")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
              <span className="font-body text-body-sm text-light-on-surface-variant">Your role</span>
              <Badge variant="lightPrimary" className="capitalize">
                {user?.role || "user"}
              </Badge>
            </div>
            {!canAdmin ? (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Operator access: view settings. Admins create users and change host/routing.
              </p>
            ) : null}
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Button asChild variant="outline" className="rounded-xl">
                <Link href="/admin/routing">Routing</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-xl">
                <Link href="/admin/host">Host slots</Link>
              </Button>
              <Button asChild className="rounded-xl xl:col-span-2">
                <Link href="/admin/users">Users</Link>
              </Button>
            </div>
          </div>
        </CardBox>
      </div>
      )}
    </div>
  );
}
