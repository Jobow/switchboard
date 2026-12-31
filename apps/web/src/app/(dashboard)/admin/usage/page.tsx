"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import AdminPageHeader from "../layout/AdminPageHeader";
import CardBox from "@/components/shared/CardBox";
import DataTable, { type DataTableColumn } from "@/components/shared/DataTable";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch, type AccountUser, type UserUsageRow } from "@/lib/api";
import { ADMIN_USAGE_ACCOUNT_COLUMNS } from "@/lib/adminLayout";
import { matchesQuery } from "@/lib/dataTable";
import { formatLatency, formatUsd } from "@/lib/formatStats";
import { usageView } from "@/lib/usageView";
import {
  usageAccountRows,
  usageDrilldownReady,
  usagePageCopy,
} from "@/lib/usageDrilldown";
import { adminErrorMessage } from "@/lib/adminErrors";
import { useApp } from "@/context/AppContext";
import type { MetricsPayload } from "@/components/chat/types";

function Metric({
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
            <p className="mt-0.5 font-body text-body-sm text-light-on-surface-variant truncate">
              {hint}
            </p>
          </TooltipTrigger>
          <TooltipContent>{hint}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

function AdminUsageInner() {
  const { token } = useApp();
  const router = useRouter();
  const search = useSearchParams();
  const selected = search.get("user") || "host";
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [host, setHost] = useState<MetricsPayload | null>(null);
  const [scoped, setScoped] = useState<MetricsPayload | null>(null);
  const [scopedUser, setScopedUser] = useState<string | null>(null);
  const [scopedFailed, setScopedFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detail, setDetail] = useState<UserUsageRow | null>(null);
  const [query, setQuery] = useState("");
  const loadCtrl = useRef<AbortController | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    try {
      const [usersRes, metricsRes] = await Promise.all([
        apiFetch("/admin/users", token, { signal }),
        apiFetch("/metrics", token, { signal }),
      ]);
      if (signal?.aborted) return;
      if (!usersRes.ok) {
        setLoadError(await adminErrorMessage(usersRes, "Could not load accounts."));
      } else {
        const body = await usersRes.json();
        setUsers((body.data || []) as AccountUser[]);
      }
      if (!metricsRes.ok) {
        setLoadError(await adminErrorMessage(metricsRes, "Could not load usage."));
      } else {
        const body = await metricsRes.json();
        setHost(body.data as MetricsPayload);
        if (usersRes.ok) setLoadError(null);
      }
      if (selected && selected !== "host") {
        const drilled = await apiFetch(
          `/metrics?user_id=${encodeURIComponent(selected)}`,
          token,
          { signal },
        );
        if (signal?.aborted) return;
        if (!drilled.ok) {
          setLoadError(await adminErrorMessage(drilled, "Could not load account usage."));
          setScoped(null);
          setScopedUser(selected);
          setScopedFailed(true);
        } else {
          const body = await drilled.json();
          setScoped(body.data as MetricsPayload);
          setScopedUser(selected);
          setScopedFailed(false);
        }
      } else {
        setScoped(null);
        setScopedUser(null);
        setScopedFailed(false);
      }
    } catch (error) {
      if (signal?.aborted) return;
      setLoadError("Could not load usage.");
      if (selected !== "host") {
        setScoped(null);
        setScopedUser(selected);
        setScopedFailed(true);
      }
    } finally {
      if (!signal?.aborted) setRefreshing(false);
    }
  }, [selected, token]);

  useEffect(() => {
    setQuery("");
  }, [selected]);

  useEffect(() => {
    loadCtrl.current?.abort();
    const controller = new AbortController();
    loadCtrl.current = controller;
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const scopedForSelected =
    selected !== "host" && scopedUser === selected ? scoped : null;
  const payload = selected === "host" ? host : scopedForSelected;
  const view = usageView(payload);
  const hostRows = useMemo(() => host?.by_user ?? [], [host]);
  const rows = useMemo(
    () => usageAccountRows(hostRows, selected),
    [hostRows, selected],
  );
  const visible = useMemo(
    () => rows.filter((row) => matchesQuery(query, [row.username])),
    [query, rows],
  );
  const selectedName = useMemo(() => {
    if (selected === "host") return "All accounts";
    return (
      users.find((row) => row.id === selected)?.username ||
      hostRows.find((row) => row.user_id === selected)?.username ||
      selected
    );
  }, [hostRows, selected, users]);
  const copy = usagePageCopy(selected, selectedName);
  const scopedSettled =
    Boolean(scopedForSelected) ||
    (selected !== "host" && scopedFailed && scopedUser === selected);
  const ready = usageDrilldownReady({
    selected,
    hostLoaded: Boolean(host),
    scopedLoaded: scopedSettled,
  });

  function onSelect(value: string) {
    if (value === "host") {
      router.replace("/admin/usage");
      return;
    }
    router.replace(`/admin/usage?user=${encodeURIComponent(value)}`);
  }

  const localWait = formatLatency(payload?.local_latency_p50_ms ?? undefined);
  const localWaitP95 = formatLatency(payload?.local_latency_p95_ms ?? undefined);
  const cloudWait = formatLatency(payload?.cloud_latency_p50_ms ?? undefined);
  const cloudWaitP95 = formatLatency(payload?.cloud_latency_p95_ms ?? undefined);
  const reasonEntries = Object.entries(payload?.by_reason || {}).filter(
    ([, count]) => count > 0,
  );

  const accountColumns = useMemo<DataTableColumn<UserUsageRow>[]>(
    () => [
      {
        id: "account",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[0],
        sortValue: (row) => row.username,
        cell: (row) => <span className="font-medium">{row.username}</span>,
      },
      {
        id: "requests",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[1],
        align: "end",
        sortValue: (row) => row.requests,
        cell: (row) => row.requests.toLocaleString(),
      },
      {
        id: "errors",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[2],
        align: "end",
        sortValue: (row) => row.errors,
        cell: (row) =>
          row.errors > 0 ? (
            <span className="text-error font-medium">{row.errors.toLocaleString()}</span>
          ) : (
            "0"
          ),
      },
      {
        id: "local",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[3],
        align: "end",
        sortValue: (row) => row.local,
        cell: (row) => row.local.toLocaleString(),
      },
      {
        id: "cloud",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[4],
        align: "end",
        sortValue: (row) => row.cloud,
        cell: (row) => row.cloud.toLocaleString(),
      },
      {
        id: "tokens",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[5],
        align: "end",
        sortValue: (row) => (row.prompt_tokens || 0) + (row.completion_tokens || 0),
        cell: (row) =>
          ((row.prompt_tokens || 0) + (row.completion_tokens || 0)).toLocaleString(),
      },
      {
        id: "p50",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[6],
        align: "end",
        sortValue: (row) => row.latency_p50_ms,
        cell: (row) => {
          const rowP50 = formatLatency(row.latency_p50_ms ?? undefined);
          return (
            <span
              className="text-light-on-surface-variant"
              title={
                row.latency_p50_ms != null
                  ? `${Math.round(row.latency_p50_ms)} ms`
                  : undefined
              }
            >
              {rowP50 ?? "—"}
            </span>
          );
        },
      },
      {
        id: "action",
        header: ADMIN_USAGE_ACCOUNT_COLUMNS[7],
        sortable: false,
        align: "end",
        cell: (row) => {
          const isSelected = selected === row.user_id;
          return (
            <div className="inline-flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghostprimary"
                size="sm"
                onClick={() => setDetail(row)}
              >
                Details
              </Button>
              <Button
                type="button"
                variant={isSelected ? "lightprimary" : "ghostprimary"}
                size="sm"
                onClick={() => onSelect(isSelected ? "host" : row.user_id)}
              >
                {isSelected ? "Viewing" : "View"}
              </Button>
            </div>
          );
        },
      },
    ],
    [selected, router],
  );

  return (
    <div className="min-w-0 flex flex-col gap-4">
      <AdminPageHeader
        title="Usage"
        subtitle={copy.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selected !== "host" ? (
              <Button
                type="button"
                variant="ghostprimary"
                size="sm"
                onClick={() => onSelect("host")}
              >
                Show all
              </Button>
            ) : null}
            <Select value={selected} onValueChange={onSelect}>
              <SelectTrigger className="w-[200px] rounded-xl">
                <SelectValue placeholder="All accounts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="host">All accounts</SelectItem>
                {users.map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.username}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-xl h-10 px-3.5"
              disabled={refreshing}
              onClick={() => {
                loadCtrl.current?.abort();
                const controller = new AbortController();
                loadCtrl.current = controller;
                void load(controller.signal);
              }}
            >
              <Icon
                icon="solar:refresh-linear"
                height={16}
                className={refreshing ? "animate-spin" : ""}
              />
              Refresh
            </Button>
          </div>
        }
      />

      {loadError ? (
        <Alert variant="lighterror">
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : null}

      {!ready ? (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : (
      <>
      {payload ? (
      <section aria-labelledby="admin-usage-traffic" className="flex flex-col gap-2">
        <h2 id="admin-usage-traffic" className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
          Traffic
        </h2>
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <Metric
            label="Requests"
            value={view.requests.toLocaleString()}
            hint={`${view.localCount.toLocaleString()} local · ${view.cloudCount.toLocaleString()} cloud`}
          />
          <Metric
            label="Errors"
            value={`${view.errorRatePct}%`}
            hint={`${view.errors.toLocaleString()} failed of ${view.requests.toLocaleString()}`}
          />
          <Metric
            label="Local / cloud"
            value={`${view.localPct}% / ${view.cloudPct}%`}
            hint={`${view.localCount.toLocaleString()} local · ${view.cloudCount.toLocaleString()} cloud`}
          />
          <Metric
            label="Tokens"
            value={view.totalTokens.toLocaleString()}
            hint={`${view.localTokens.toLocaleString()} local · ${view.cloudTokens.toLocaleString()} cloud`}
          />
          <Metric
            label="Local wait"
            value={localWait ?? "—"}
            hint={localWaitP95 ? `p95 ${localWaitP95}` : "No local samples yet"}
          />
          <Metric
            label="Cloud wait"
            value={cloudWait ?? "—"}
            hint={cloudWaitP95 ? `p95 ${cloudWaitP95}` : "No cloud samples yet"}
          />
        </div>
      </section>
      ) : null}

      <CardBox className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="font-title text-title-md">
              {selected === "host" ? "By account" : "This account"}
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
              {copy.tableHint}
            </p>
          </div>
          <Badge variant="lightInfo" className="tabular-nums">
            {rows.length} {rows.length === 1 ? "account" : "accounts"}
          </Badge>
        </div>

        {rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-light-outline-variant/70 py-8 px-4 text-center">
            <p className="text-sm font-medium">{copy.emptyTitle}</p>
            <p className="text-xs text-light-on-surface-variant mt-1">
              {copy.emptyDescription}
            </p>
            {selected !== "host" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3 rounded-xl"
                onClick={() => onSelect("host")}
              >
                Show all accounts
              </Button>
            ) : null}
          </div>
        ) : (
          <DataTable
            rows={visible}
            columns={accountColumns}
            getRowId={(row) => row.user_id}
            toolbar={
              <Input
                aria-label="Search accounts"
                placeholder="Search username…"
                className="w-full sm:w-56"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            }
            countLabel={`${visible.length} of ${rows.length}`}
            emptyTitle="No matching accounts"
            emptyDescription="Try a different username search."
            emptyAction={
              query.trim() ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-xl"
                  onClick={() => setQuery("")}
                >
                  Clear search
                </Button>
              ) : null
            }
            getRowClassName={(row) =>
              selected === row.user_id ? "bg-lightprimary/40" : undefined
            }
          />
        )}
      </CardBox>

      {payload ? (
      <>
      <section aria-labelledby="admin-usage-cost" className="flex flex-col gap-2">
        <h2 id="admin-usage-cost" className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
          Routing and cost
        </h2>
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
          <Metric
            label="Auto stayed local"
            value={view.autoLocal.toLocaleString()}
          />
          <Metric
            label="Auto went cloud"
            value={view.autoCloud.toLocaleString()}
          />
          <Metric
            label="Force cloud"
            value={view.forcedCloud.toLocaleString()}
            hint={`${view.forceCloudRetries.toLocaleString()} retries`}
          />
          <Metric
            label="Fallbacks"
            value={view.fallbacks.toLocaleString()}
            hint={`${view.fallbackError.toLocaleString()} error · ${view.fallbackTtft.toLocaleString()} slow start`}
          />
          <Metric
            label="Local billed"
            value={formatUsd(view.localBilledUsd)}
            hint="Host GPU · $0 invoice"
          />
          <Metric
            label="Cloud billed"
            value={formatUsd(view.cloudBilledUsd)}
            hint={`${formatUsd(payload?.cloud_input_per_million ?? 0.3)} in · ${formatUsd(payload?.cloud_output_per_million ?? 2.5)} out per 1M · est.`}
          />
          <Metric
            label="Kept local"
            value={formatUsd(view.keptLocalUsd)}
            hint="Local tokens repriced at cloud rates · est."
          />
        </div>
      </section>

      <section aria-labelledby="admin-usage-analysis" className="flex flex-col gap-2">
        <h2 id="admin-usage-analysis" className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
          Analysis
        </h2>
        <div className="grid gap-3 grid-cols-1 xl:grid-cols-3">
        <CardBox>
          <h3 className="font-title text-title-md">Route mix</h3>
          <p className="mt-1 mb-3 font-body text-body-sm text-light-on-surface-variant tabular-nums">
            Local {view.localCount.toLocaleString()} ({view.localPct}%) · Cloud{" "}
            {view.cloudCount.toLocaleString()} ({view.cloudPct}%)
            {view.otherCount > 0
              ? ` · Other ${view.otherCount.toLocaleString()} (${view.otherPct}%)`
              : ""}
          </p>
          {view.requests > 0 ? (
            <div
              className="h-3 w-full rounded-full overflow-hidden flex bg-light-surface-container dark:bg-dark-surface-container"
              role="img"
              aria-label={`Local ${view.localPct} percent, cloud ${view.cloudPct} percent`}
            >
              <span
                className="h-full bg-success"
                style={{ width: `${(view.localCount / view.requests) * 100}%` }}
              />
              <span
                className="h-full bg-brand-navy"
                style={{ width: `${(view.cloudCount / view.requests) * 100}%` }}
              />
              {view.otherCount > 0 ? (
                <span
                  className="h-full bg-light-outline dark:bg-dark-outline"
                  style={{ width: `${(view.otherCount / view.requests) * 100}%` }}
                />
              ) : null}
            </div>
          ) : (
            <p className="font-body text-body-sm text-light-on-surface-variant">
              No route samples yet.
            </p>
          )}
        </CardBox>
        <CardBox>
          <h3 className="font-title text-title-md mb-3">Auto decisions</h3>
          <ul className="space-y-2">
            {[
              ["Stayed local", view.autoLocal],
              ["Went cloud", view.autoCloud],
              ["Forced cloud", view.forcedCloud],
              ["Fallbacks", view.fallbacks],
            ].map(([label, count]) => (
              <li key={String(label)} className="flex items-center justify-between gap-3">
                <span className="font-label text-label-md">{label}</span>
                <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                  {Number(count).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </CardBox>
        <CardBox>
          <h3 className="font-title text-title-md mb-3">Auto score</h3>
          <ul className="space-y-2">
            {[
              ["Under the bar", view.autoScoreUnder],
              ["Hit the bar", view.autoScoreHit],
              ["No score signals", view.autoNoSignals],
            ].map(([label, count]) => (
              <li key={String(label)} className="flex items-center justify-between gap-3">
                <span className="font-label text-label-md">{label}</span>
                <span className="font-code text-code-sm tabular-nums text-light-on-surface-variant">
                  {Number(count).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 font-body text-body-sm text-light-on-surface-variant">
            Reasons:{" "}
            {reasonEntries
              .map(([reason, count]) => `${reason.replaceAll("_", " ")} ${count}`)
              .join(" · ") || "none yet"}
          </p>
        </CardBox>
        </div>
      </section>
      </>
      ) : null}
      </>
      )}

      <Sheet open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>{detail?.username || "Account"}</SheetTitle>
            <SheetDescription>Usage recorded for this account.</SheetDescription>
          </SheetHeader>
          {detail ? (
            <dl className="mt-4 grid grid-cols-2 gap-3">
              {[
                ["Requests", detail.requests.toLocaleString()],
                ["Successes", detail.successes.toLocaleString()],
                ["Errors", detail.errors.toLocaleString()],
                ["Error rate", `${Math.round((detail.error_rate || 0) * 100)}%`],
                ["Local", detail.local.toLocaleString()],
                ["Cloud", detail.cloud.toLocaleString()],
                ["Prompt tokens", (detail.prompt_tokens || 0).toLocaleString()],
                ["Completion tokens", (detail.completion_tokens || 0).toLocaleString()],
                [
                  "p50",
                  formatLatency(detail.latency_p50_ms ?? undefined) ?? "—",
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                    {label}
                  </dt>
                  <dd className="mt-1 font-code text-code-sm tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

export default function AdminUsagePage() {
  return (
    <Suspense fallback={<div className="text-sm text-light-on-surface-variant">Loading usage…</div>}>
      <AdminUsageInner />
    </Suspense>
  );
}
