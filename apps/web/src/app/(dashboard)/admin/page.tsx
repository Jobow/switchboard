"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch, isAdminRole, type AccountUser } from "@/lib/api";
import { useApp } from "@/context/AppContext";

const BCrumb = [{ title: "Overview" }];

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
    description: "Rate limits, concurrency, and audit flags for this host.",
    href: "/admin/host",
    icon: "solar:server-linear",
    adminOnly: false,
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
    <CardBox className="!p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-darklink">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-dark dark:text-white truncate">
            {value}
          </p>
          {hint ? <p className="mt-1 text-xs text-darklink truncate">{hint}</p> : null}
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
  const { token, user, status, metrics, statusLabel } = useApp();
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [routingSource, setRoutingSource] = useState<string>("—");
  const [hostSource, setHostSource] = useState<string>("—");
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
  }, [load]);

  const activeUsers = users.filter((u) => u.is_active !== false).length;
  const adminCount = users.filter((u) => u.role === "admin").length;
  const localUp = Boolean(status?.ollama.up);
  const cloudUp = Boolean(status?.cloud.up);

  return (
    <>
      <BreadcrumbComp title="Admin overview" items={BCrumb} />

      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-dark dark:text-white">
            Host control plane
          </h2>
          <p className="mt-1 text-sm text-darklink max-w-2xl">
            Manage accounts, routing policy, and host limits for this Switchboard
            instance. Signed in as{" "}
            <span className="font-medium text-ld">{user?.username}</span>.
          </p>
        </div>
        <Badge variant={statusLabel === "ok" || statusLabel === "ready" ? "lightSuccess" : "lightWarning"}>
          API · {statusLabel}
        </Badge>
      </div>

      <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        <StatCard
          label="Users"
          value={String(users.length)}
          hint={`${activeUsers} active · ${adminCount} admin`}
          icon="solar:users-group-rounded-linear"
          tone="primary"
        />
        <StatCard
          label="Local backend"
          value={localUp ? "Up" : "Down"}
          hint={status?.ollama.model || status?.local_backend || "—"}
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
          value={String(metrics?.requests ?? 0)}
          hint={
            metrics
              ? `${Math.round((metrics.error_rate || 0) * 100)}% errors · p50 ${metrics.latency_p50_ms ?? "—"}ms`
              : "No metrics yet"
          }
          icon="solar:chart-2-linear"
          tone="info"
        />
      </div>

      <div className="grid gap-6 grid-cols-1 xl:grid-cols-3 mb-6">
        <CardBox className="xl:col-span-2">
          <h5 className="card-title">Modules</h5>
          <p className="text-sm text-darklink mt-1 mb-5">
            Jump into a configuration area. Operators can view; admins can mutate.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            {QUICK_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-3xl border border-ld p-4 hover:border-primary hover:bg-lightprimary/40 transition-colors"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-lightprimary text-primary">
                  <Icon icon={link.icon} height={20} width={20} />
                </span>
                <h6 className="mt-3 font-semibold text-dark dark:text-white">
                  {link.title}
                </h6>
                <p className="mt-1 text-xs text-darklink leading-relaxed">
                  {link.description}
                </p>
              </Link>
            ))}
          </div>
        </CardBox>

        <CardBox>
          <h5 className="card-title">Config sources</h5>
          <div className="mt-5 flex flex-col gap-4">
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
            <Button asChild className="mt-2 w-full">
              <Link href="/admin/users">
                <Icon icon="solar:user-plus-outline" height={18} />
                Manage users
              </Link>
            </Button>
          </div>
        </CardBox>
      </div>

      <CardBox>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h5 className="card-title">Route mix</h5>
            <p className="text-sm text-darklink mt-1">
              Local {Math.round(metrics?.local_pct ?? 0)}% · Cloud{" "}
              {Math.round(metrics?.cloud_pct ?? 0)}%
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link href="/usage">Open usage</Link>
          </Button>
        </div>
      </CardBox>
    </>
  );
}
