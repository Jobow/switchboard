"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch, type AccountUser, type AuditRow } from "@/lib/api";
import { formatWhen } from "@/lib/adminUsers";
import { matchesQuery } from "@/lib/dataTable";
import { formatLatency } from "@/lib/formatStats";
import { adminErrorMessage } from "@/lib/adminErrors";
import { routeDisplayLabel } from "@/lib/routeChoice";
import { ADMIN_AUDIT_COLUMNS } from "@/lib/adminLayout";
import { auditDetailFields } from "@/lib/auditDetail";
import { useApp } from "@/context/AppContext";

const EVENTS = [
  "all",
  "route",
  "route_stream",
  "admin_user_create",
  "admin_user_patch",
  "admin_sessions_revoke",
  "admin_routing_put",
  "admin_routing_reset",
  "admin_host_put",
  "admin_host_reset",
];

export default function AdminAuditPage() {
  const { token } = useApp();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [event, setEvent] = useState("all");
  const [userId, setUserId] = useState("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditRow | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (event !== "all") params.set("event", event);
      if (userId !== "all") params.set("user_id", userId);
      const [auditRes, usersRes] = await Promise.all([
        apiFetch(`/admin/audit?${params.toString()}`, token),
        apiFetch("/admin/users", token),
      ]);
      if (!auditRes.ok) {
        setLoadError(await adminErrorMessage(auditRes, "Could not load audit events."));
      } else {
        const body = await auditRes.json();
        setRows((body.data || []) as AuditRow[]);
        setLoadError(null);
      }
      if (usersRes.ok) {
        const body = await usersRes.json();
        setUsers((body.data || []) as AccountUser[]);
      } else if (auditRes.ok) {
        setLoadError(await adminErrorMessage(usersRes, "Could not load accounts."));
      }
    } finally {
      setLoading(false);
    }
  }, [event, token, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = event !== "all" || userId !== "all" || query.trim().length > 0;

  const visible = useMemo(
    () =>
      rows.filter((row) =>
        matchesQuery(query, [
          row.username || "api",
          row.event,
          routeDisplayLabel(row.route),
          row.route,
          row.success === false ? "error" : "ok",
        ]),
      ),
    [query, rows],
  );

  const columns = useMemo<DataTableColumn<AuditRow>[]>(
    () => [
      {
        id: "time",
        header: ADMIN_AUDIT_COLUMNS[0],
        sortValue: (row) => row.logged_at,
        cell: (row) => (
          <span className="text-xs text-darklink tabular-nums">
            {formatWhen(row.logged_at)}
          </span>
        ),
      },
      {
        id: "user",
        header: ADMIN_AUDIT_COLUMNS[1],
        sortValue: (row) => row.username || "api",
        cell: (row) => (
          <span className="font-medium text-dark dark:text-white">
            {row.username || "api"}
          </span>
        ),
      },
      {
        id: "event",
        header: ADMIN_AUDIT_COLUMNS[2],
        sortValue: (row) => row.event,
        cell: (row) => (
          <>
            <code className="rounded-md bg-muted/60 px-2 py-0.5 text-xs font-mono text-dark dark:text-white">
              {row.event || "—"}
            </code>
            {auditDetailFields(row).length > 0 ? (
              <p className="mt-1 text-xs text-light-primary dark:text-dark-primary">
                Details
              </p>
            ) : null}
          </>
        ),
      },
      {
        id: "route",
        header: ADMIN_AUDIT_COLUMNS[3],
        sortValue: (row) => routeDisplayLabel(row.route),
        cell: (row) => (
          <span className="text-darklink">{routeDisplayLabel(row.route)}</span>
        ),
      },
      {
        id: "score",
        header: ADMIN_AUDIT_COLUMNS[4],
        sortValue: (row) => row.score,
        cell: (row) => (
          <span className="tabular-nums text-darklink">
            {typeof row.score === "number"
              ? `${row.score}${
                  typeof row.threshold === "number" ? ` / ${row.threshold}` : ""
                }`
              : "—"}
          </span>
        ),
      },
      {
        id: "result",
        header: ADMIN_AUDIT_COLUMNS[5],
        sortValue: (row) => (row.success === false ? "error" : "ok"),
        cell: (row) =>
          row.success === false ? (
            <Badge variant="lightError">error</Badge>
          ) : (
            <Badge variant="lightSuccess">ok</Badge>
          ),
      },
      {
        id: "latency",
        header: ADMIN_AUDIT_COLUMNS[6],
        align: "end",
        sortValue: (row) => row.latency_ms,
        cell: (row) => {
          const formattedLat =
            typeof row.latency_ms === "number" ? formatLatency(row.latency_ms) : null;
          return (
            <span
              className="tabular-nums text-darklink"
              title={
                typeof row.latency_ms === "number"
                  ? `${Math.round(row.latency_ms)} ms`
                  : undefined
              }
            >
              {formattedLat ?? "—"}
            </span>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="min-w-0 flex flex-col gap-4">
      <AdminPageHeader
        title="Audit"
        subtitle="Recent routing and administrative events, newest first. Prompts stay hidden unless prompt logging is enabled."
        actions={
          <Badge variant="lightInfo" className="tabular-nums">
            {rows.length} {rows.length === 1 ? "event" : "events"}
          </Badge>
        }
      />

      {loadError ? (
        <Alert variant="lighterror">
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : null}

      <CardBox className="min-w-0">
        <div className="flex flex-col gap-3 mb-3">
          <div className="flex items-center gap-2">
            <h2 className="font-title text-title-md">Recent events</h2>
            {hasFilters ? (
              <Button
                type="button"
                variant="ghostprimary"
                size="sm"
                onClick={() => {
                  setEvent("all");
                  setUserId("all");
                  setQuery("");
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Input
              aria-label="Search audit events"
              placeholder="Search user, event, route, result…"
              className="w-full"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select value={event} onValueChange={setEvent}>
              <SelectTrigger className="w-full rounded-xl">
                <SelectValue placeholder="Event" />
              </SelectTrigger>
              <SelectContent>
                {EVENTS.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name === "all" ? "All events" : name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger className="w-full rounded-xl">
                <SelectValue placeholder="Account" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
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
              disabled={loading}
              onClick={() => void load()}
            >
              <Icon
                icon="solar:refresh-linear"
                height={16}
                className={loading ? "animate-spin" : ""}
              />
              Refresh
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col gap-2 py-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <DataTable
            rows={visible}
            columns={columns}
            getRowId={(row, index) =>
              `${row.logged_at || "event"}-${row.event || "row"}-${index}`
            }
            initialSort={{ id: "time", direction: "desc" }}
            countLabel={`${visible.length} of ${rows.length}`}
            emptyTitle="No matching audit events"
            emptyDescription={
              hasFilters
                ? "Try broadening the event, account, or search filter."
                : "Events will appear here as users chat and admins update settings."
            }
            emptyAction={
              hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-xl"
                  onClick={() => {
                    setEvent("all");
                    setUserId("all");
                    setQuery("");
                  }}
                >
                  Reset filters
                </Button>
              ) : null
            }
            onRowClick={setSelected}
          />
        )}
      </CardBox>

      <Sheet open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{selected?.event || "Audit event"}</SheetTitle>
            <SheetDescription>
              {selected?.username || "api"} · {formatWhen(selected?.logged_at)}
            </SheetDescription>
          </SheetHeader>
          <dl className="mt-4 flex flex-col gap-3">
            <div>
              <dt className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                Route
              </dt>
              <dd className="mt-1 text-sm">{routeDisplayLabel(selected?.route)}</dd>
            </div>
            {selected
              ? auditDetailFields(selected).map((field) => (
                  <div key={field.label}>
                    <dt className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                      {field.label}
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap break-words font-code text-code-sm">
                      {field.value}
                    </dd>
                  </div>
                ))
              : null}
          </dl>
        </SheetContent>
      </Sheet>
    </div>
  );
}
