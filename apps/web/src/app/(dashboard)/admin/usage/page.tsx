"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiFetch, type AccountUser, type UserUsageRow } from "@/lib/api";
import { formatLatency } from "@/lib/formatStats";
import { adminErrorMessage } from "@/lib/adminErrors";
import { useApp } from "@/context/AppContext";
import type { MetricsPayload } from "@/components/chat/types";

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Usage" },
];

function AdminUsageInner() {
  const { token } = useApp();
  const router = useRouter();
  const search = useSearchParams();
  const selected = search.get("user") || "host";
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [host, setHost] = useState<MetricsPayload | null>(null);
  const [scoped, setScoped] = useState<MetricsPayload | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [usersRes, metricsRes] = await Promise.all([
        apiFetch("/admin/users", token),
        apiFetch("/metrics", token),
      ]);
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
        );
        if (!drilled.ok) {
          setLoadError(await adminErrorMessage(drilled, "Could not load account usage."));
        } else {
          const body = await drilled.json();
          setScoped(body.data as MetricsPayload);
        }
      } else {
        setScoped(null);
      }
    } finally {
      setRefreshing(false);
    }
  }, [selected, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const view = selected === "host" ? host : scoped;
  const rows = host?.by_user || [];
  const selectedName = useMemo(() => {
    if (selected === "host") return "All accounts";
    return users.find((row) => row.id === selected)?.username || selected;
  }, [selected, users]);

  function onSelect(value: string) {
    if (value === "host") {
      router.replace("/admin/usage");
      return;
    }
    router.replace(`/admin/usage?user=${encodeURIComponent(value)}`);
  }

  const totalTokens = (view?.prompt_tokens ?? 0) + (view?.completion_tokens ?? 0);

  return (
    <div className="min-w-0">
      <BreadcrumbComp
        title="Team usage"
        subtitle={`Host totals with a per-account breakdown. Currently viewing ${selectedName}.`}
        items={BCrumb}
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
              onClick={() => void load()}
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
        <p className="mb-4 rounded-xl border border-error/40 bg-lighterror/40 px-4 py-3 text-sm text-error">
          {loadError}
        </p>
      ) : null}

      <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        <CardBox className="!p-5 border border-border/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                Requests
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-dark dark:text-white">
                {(view?.requests ?? 0).toLocaleString()}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-lightprimary text-primary">
              <Icon icon="solar:chart-2-linear" height={20} />
            </span>
          </div>
        </CardBox>

        <CardBox className="!p-5 border border-border/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                Errors
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-dark dark:text-white">
                {Math.round((view?.error_rate || 0) * 100)}%
              </p>
            </div>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-lighterror text-error">
              <Icon icon="solar:danger-triangle-linear" height={20} />
            </span>
          </div>
        </CardBox>

        <CardBox className="!p-5 border border-border/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                Local / cloud
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-dark dark:text-white">
                {Math.round(view?.local_pct ?? 0)}% / {Math.round(view?.cloud_pct ?? 0)}%
              </p>
            </div>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-lightsuccess text-success">
              <Icon icon="solar:routing-2-linear" height={20} />
            </span>
          </div>
        </CardBox>

        <CardBox className="!p-5 border border-border/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                Tokens
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-dark dark:text-white">
                {totalTokens.toLocaleString()}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-lightinfo text-info">
              <Icon icon="solar:document-text-linear" height={20} />
            </span>
          </div>
        </CardBox>
      </div>

      <CardBox className="border border-border/60 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h5 className="card-title">By account</h5>
            <p className="text-sm text-darklink mt-0.5">
              Select an account to filter the summary cards above.
            </p>
          </div>
          <Badge variant="lightInfo" className="tabular-nums">
            {rows.length} {rows.length === 1 ? "account" : "accounts"}
          </Badge>
        </div>

        {rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border py-12 px-4 text-center">
            <p className="text-sm font-medium text-dark dark:text-white">
              No account usage recorded yet
            </p>
            <p className="text-xs text-darklink mt-1">
              Usage rows appear once accounts send requests through Switchboard.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-2 px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                  <TableHead className="text-right">Errors</TableHead>
                  <TableHead className="text-right">Local</TableHead>
                  <TableHead className="text-right">Cloud</TableHead>
                  <TableHead className="text-right">Tokens</TableHead>
                  <TableHead className="text-right">p50</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row: UserUsageRow) => {
                  const isSelected = selected === row.user_id;
                  const rowTokens =
                    (row.prompt_tokens || 0) + (row.completion_tokens || 0);
                  const rowP50 = formatLatency(row.latency_p50_ms ?? undefined);
                  return (
                    <TableRow
                      key={row.user_id}
                      className={isSelected ? "bg-lightprimary/40" : undefined}
                    >
                      <TableCell className="font-medium text-dark dark:text-white">
                        {row.username}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.requests.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.errors > 0 ? (
                          <span className="text-error font-medium">
                            {row.errors.toLocaleString()}
                          </span>
                        ) : (
                          "0"
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.local.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.cloud.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {rowTokens.toLocaleString()}
                      </TableCell>
                      <TableCell
                        className="text-right tabular-nums text-darklink"
                        title={
                          row.latency_p50_ms != null
                            ? `${Math.round(row.latency_p50_ms)} ms`
                            : undefined
                        }
                      >
                        {rowP50 ?? "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant={isSelected ? "lightprimary" : "ghostprimary"}
                          size="sm"
                          onClick={() => onSelect(isSelected ? "host" : row.user_id)}
                        >
                          {isSelected ? "Viewing" : "View"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardBox>
    </div>
  );
}

export default function AdminUsagePage() {
  return (
    <Suspense fallback={<div className="text-sm text-darklink">Loading usage…</div>}>
      <AdminUsageInner />
    </Suspense>
  );
}
