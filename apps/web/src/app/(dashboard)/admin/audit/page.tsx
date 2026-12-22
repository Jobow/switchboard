"use client";

import { useCallback, useEffect, useState } from "react";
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
import { apiFetch, type AccountUser, type AuditRow } from "@/lib/api";
import { formatWhen } from "@/lib/adminUsers";
import { formatLatency } from "@/lib/formatStats";
import { adminErrorMessage } from "@/lib/adminErrors";
import { routeDisplayLabel } from "@/lib/routeChoice";
import { useApp } from "@/context/AppContext";

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Audit" },
];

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

  const hasFilters = event !== "all" || userId !== "all";

  return (
    <div className="min-w-0">
      <BreadcrumbComp
        title="Audit log"
        subtitle="Recent routing and administrative events, newest first. Prompts stay hidden unless prompt logging is enabled."
        items={BCrumb}
        actions={
          <Badge variant="lightInfo" className="tabular-nums">
            {rows.length} {rows.length === 1 ? "event" : "events"}
          </Badge>
        }
      />

      {loadError ? (
        <p className="mb-4 rounded-xl border border-error/40 bg-lighterror/40 px-4 py-3 text-sm text-error">
          {loadError}
        </p>
      ) : null}

      <CardBox className="border border-border/60 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2">
            <h5 className="card-title">Recent events</h5>
            {hasFilters ? (
              <Button
                type="button"
                variant="ghostprimary"
                size="sm"
                onClick={() => {
                  setEvent("all");
                  setUserId("all");
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Select value={event} onValueChange={setEvent}>
              <SelectTrigger className="w-full sm:w-[190px] rounded-xl">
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
              <SelectTrigger className="w-full sm:w-[175px] rounded-xl">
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

        {rows.length === 0 && !loading ? (
          <div className="rounded-2xl border border-dashed border-border py-12 px-4 text-center">
            <p className="text-sm font-medium text-dark dark:text-white">
              No matching audit events
            </p>
            <p className="text-xs text-darklink mt-1">
              {hasFilters
                ? "Try broadening the event or account filter."
                : "Events will appear here as users chat and admins update settings."}
            </p>
            {hasFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4 rounded-xl"
                onClick={() => {
                  setEvent("all");
                  setUserId("all");
                }}
              >
                Reset filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto -mx-2 px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Error</TableHead>
                  <TableHead>Prompt</TableHead>
                  <TableHead className="text-right">Latency</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => {
                  const formattedLat =
                    typeof row.latency_ms === "number"
                      ? formatLatency(row.latency_ms)
                      : null;
                  return (
                    <TableRow key={`${row.logged_at}-${index}`}>
                      <TableCell className="text-xs text-darklink tabular-nums">
                        {formatWhen(row.logged_at)}
                      </TableCell>
                      <TableCell className="font-medium text-dark dark:text-white">
                        {row.username || "api"}
                      </TableCell>
                      <TableCell>
                        <code className="rounded-md bg-muted/60 px-2 py-0.5 text-xs font-mono text-dark dark:text-white">
                          {row.event || "—"}
                        </code>
                      </TableCell>
                      <TableCell className="text-darklink">
                        {routeDisplayLabel(row.route)}
                      </TableCell>
                      <TableCell
                        className="max-w-[180px] truncate font-mono text-xs text-darklink"
                        title={row.model || undefined}
                      >
                        {row.model || "—"}
                      </TableCell>
                      <TableCell>
                        {row.success === false ? (
                          <Badge variant="lightError">error</Badge>
                        ) : (
                          <Badge variant="lightSuccess">ok</Badge>
                        )}
                      </TableCell>
                      <TableCell
                        className="max-w-[180px] truncate text-xs text-darklink"
                        title={row.error || undefined}
                      >
                        {row.error || "—"}
                      </TableCell>
                      <TableCell
                        className="max-w-[180px] truncate text-xs text-darklink"
                        title={row.prompt || undefined}
                      >
                        {row.prompt || "—"}
                      </TableCell>
                      <TableCell
                        className="text-right tabular-nums text-darklink"
                        title={
                          typeof row.latency_ms === "number"
                            ? `${Math.round(row.latency_ms)} ms`
                            : undefined
                        }
                      >
                        {formattedLat ?? "—"}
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
