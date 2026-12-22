"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch, isAdminRole, type AccountUser } from "@/lib/api";
import { localRuntimeUp } from "@/lib/routeChoice";
import { formatLatency } from "@/lib/formatStats";
import { useApp } from "@/context/AppContext";

const BCrumb = [{ title: "Admin" }, { title: "Overview" }];

type QuickLink = {
  title: string;
  description: string;
  href: string;
  icon: string;
  adminOnly?: boolean;
};

const QUICK_LINKS: QuickLink[] = [
  {
    title: "Users",
    description: "Create accounts and assign admin / operator / user roles.",
    href: "/admin/users",
    icon: "solar:users-group-rounded-linear",
  },
  {
    title: "Routing",
    description: "Auto-route policy, models, profiles, and timeouts.",
    href: "/admin/routing",
    icon: "solar:map-arrow-right-linear",
  },
  {
    title: "Host",
    description: "Rate limits, upload size, concurrency, and audit flags for this host.",
    href: "/admin/host",
    icon: "solar:server-linear",
    adminOnly: false,
  },
  {
    title: "Usage",
    description: "Host totals and per-account request breakdown.",
    href: "/admin/usage",
    icon: "solar:chart-2-linear",
  },
  {
    title: "Audit",
    description: "Recent route and admin events with usernames.",
    href: "/admin/audit",
    icon: "solar:clipboard-list-linear",
  },
];

function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "primary",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: string;
  tone?: "primary" | "success" | "warning" | "error" | "info";
}) {
  const toneClass = {
    primary: "bg-lightprimary text-primary",
    success: "bg-lightsuccess text-success",
    warning: "bg-lightwarning text-warning",
    error: "bg-lighterror text-error",
    info: "bg-lightinfo text-info",
  }[tone];

  return (
    <CardBox className="!p-5 border border-border/60">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-darklink">
            {label}
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-dark dark:text-white truncate">
            {value}
          </p>
          {hint ? (
            <p className="mt-1.5 text-xs text-darklink truncate" title={hint}>
              {hint}
            </p>
          ) : null}
        </div>
        <span
          className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${toneClass}`}
        >
          <Icon icon={icon} height={22} width={22} />
        </span>
      </div>
    </CardBox>
  );
}

export default function AdminOverviewPage() {
  const { token, user, status, metrics, statusLabel, refreshMeta } = useApp();
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [routingSource, setRoutingSource] = useState<string>("—");
  const [hostSource, setHostSource] = useState<string>("—");
  const [refreshing, setRefreshing] = useState(false);
  const canAdmin = isAdminRole(user?.role);

  const load = useCallback(async () => {
    const [usersRes, routingRes, hostRes] = await Promise.all([
      apiFetch("/admin/users", token),
      apiFetch("/admin/routing", token),
      apiFetch("/admin/host", token),
    ]);
    if (usersRes.ok) {
      const body = await usersRes.json();
      setUsers((body.data || []) as AccountUser[]);
    }
    if (routingRes.ok) {
      const body = await routingRes.json();
      setRoutingSource(String(body.data?.source || "toml"));
    }
    if (hostRes.ok) {
      const body = await hostRes.json();
      setHostSource(String(body.data?.source || "toml"));
    }
  }, [token]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
      void refreshMeta();
    }, 15000);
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
  const healthyApi =
    statusLabel === "ok" ||
    statusLabel === "ready" ||
    statusLabel.includes("local") ||
    statusLabel.includes("cloud");

  return (
    <>
      <BreadcrumbComp
        title="Host control plane"
        subtitle={`Manage accounts, routing policy, and host limits for this Switchboard instance. Signed in as ${user?.username ?? "—"}.`}
        items={BCrumb}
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

      <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        <StatCard
          label="Users"
          value={users.length.toLocaleString()}
          hint={`${activeUsers} active · ${adminCount} admin`}
          icon="solar:users-group-rounded-linear"
          tone="primary"
        />
        <StatCard
          label="Local"
          value={localUp ? "Up" : "Down"}
          hint={`Ollama ${status?.ollama.up ? "up" : "down"} · Unsloth ${
            unslothUp ? "up" : "down"
          }`}
          icon="solar:cpu-bolt-linear"
          tone={localUp ? "success" : "error"}
        />
        <StatCard
          label="Cloud"
          value={
            !status?.cloud.configured ? "Not set" : cloudUp ? "Up" : "Down"
          }
          hint={status?.cloud.model || "—"}
          icon="solar:cloud-linear"
          tone={
            !status?.cloud.configured ? "warning" : cloudUp ? "success" : "error"
          }
        />
        <StatCard
          label="Requests"
          value={(metrics?.requests ?? 0).toLocaleString()}
          hint={
            metrics
              ? `${Math.round((metrics.error_rate || 0) * 100)}% errors · p50 ${p50 ?? "—"}`
              : "No metrics yet"
          }
          icon="solar:chart-2-linear"
          tone="info"
        />
      </div>

      <div className="grid gap-6 grid-cols-1 xl:grid-cols-3 mb-6">
        <CardBox className="xl:col-span-2 border border-border/60">
          <h5 className="card-title">Modules</h5>
          <p className="text-sm text-darklink mt-1 mb-5">
            Jump into a configuration area. Operators can view; admins can mutate.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {QUICK_LINKS.map((link) => {
              const description =
                link.href === "/admin/users" && !canAdmin
                  ? "View accounts, roles, and sessions. Only admins can mutate."
                  : link.description;
              return (
              <Link
                key={link.href}
                href={link.href}
                className="group rounded-2xl border border-border/80 bg-background/60 p-4 hover:border-primary/60 hover:bg-lightprimary/30 hover:shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-lightprimary text-primary">
                    <Icon icon={link.icon} height={20} width={20} />
                  </span>
                  <Icon
                    icon="solar:arrow-right-linear"
                    height={16}
                    className="text-darklink opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-primary transition-all"
                  />
                </div>
                <h6 className="mt-3 font-semibold text-dark dark:text-white group-hover:text-primary transition-colors">
                  {link.title}
                </h6>
                <p className="mt-1 text-xs text-darklink leading-relaxed">
                  {description}
                </p>
              </Link>
              );
            })}
          </div>
        </CardBox>

        <CardBox className="border border-border/60">
          <h5 className="card-title">Config sources</h5>
          <div className="mt-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-darklink">Routing</span>
              <Badge variant="lightInfo">{routingSource}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-darklink">Host</span>
              <Badge variant="lightInfo">{hostSource}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-darklink">Local first</span>
              <Badge variant={status?.local_first ? "lightSuccess" : "lightSecondary"}>
                {status?.local_first ? "on" : "off"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-darklink">Ollama</span>
              <span className="text-xs font-medium text-dark dark:text-white truncate max-w-[150px]">
                {status?.ollama.detail || (status?.ollama.up ? "ok" : "down")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-darklink">Unsloth</span>
              <span className="text-xs font-medium text-dark dark:text-white truncate max-w-[150px]">
                {status?.unsloth?.detail || (unslothUp ? "ok" : "down")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-darklink">Cloud detail</span>
              <span className="text-xs font-medium text-dark dark:text-white truncate max-w-[150px]">
                {status?.cloud.detail ||
                  (!status?.cloud.configured ? "not set" : cloudUp ? "ok" : "down")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/70">
              <span className="text-sm text-darklink">Your role</span>
              <Badge variant="lightPrimary" className="capitalize">
                {user?.role || "user"}
              </Badge>
            </div>
            {!canAdmin ? (
              <p className="text-xs text-darklink">
                You have operator access: view settings, but only admins can create
                users or change host/routing.
              </p>
            ) : null}
            <Button asChild className="mt-2 w-full rounded-xl">
              <Link href="/admin/users">
                <Icon icon="solar:user-plus-outline" height={18} />
                Manage users
              </Link>
            </Button>
          </div>
        </CardBox>
      </div>

      <CardBox className="border border-border/60">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h5 className="card-title">Route mix</h5>
            <p className="text-sm text-darklink mt-1 tabular-nums">
              Local {Math.round(metrics?.local_pct ?? 0)}% · Cloud{" "}
              {Math.round(metrics?.cloud_pct ?? 0)}%
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="rounded-xl" asChild>
              <Link href="/admin/audit">Open audit</Link>
            </Button>
            <Button variant="outline" size="sm" className="rounded-xl" asChild>
              <Link href="/admin/usage">Open usage</Link>
            </Button>
          </div>
        </div>
        {(metrics?.by_user || []).length > 0 ? (
          <div className="mt-5 pt-4 border-t border-border/70">
            <p className="text-xs font-semibold uppercase tracking-wider text-darklink mb-3">
              Top accounts
            </p>
            <ul className="divide-y divide-border/60">
              {(metrics?.by_user || []).slice(0, 5).map((row) => (
                <li
                  key={row.user_id}
                  className="flex items-center justify-between py-2.5 text-sm"
                >
                  <Link
                    href={`/admin/usage?user=${encodeURIComponent(row.user_id)}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {row.username}
                  </Link>
                  <span className="text-darklink tabular-nums">
                    {row.requests.toLocaleString()} requests · {row.errors.toLocaleString()} errors
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardBox>
    </>
  );
}
