"use client";

import Link from "next/link";
import { useState } from "react";
import ColorThemePicker from "@/components/shared/ColorThemePicker";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useApp } from "@/context/AppContext";
import { isAdminRole, profileLabel, routeLabel } from "@/lib/api";
import {
  hostRuntimeViews,
  hostStatusPhrase,
  passwordHelp,
  profileView,
  samplingSummary,
  usageSummary,
  type HostRuntimeView,
} from "@/lib/profileView";
import { cn } from "@/lib/utils";

const CARD =
  "rounded-2xl bg-light-surface/90 dark:bg-dark-surface/70 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-2xs p-4 sm:p-5 sb-rise";

const MUTED =
  "text-light-on-surface-variant dark:text-dark-on-surface-variant";

const ACTION =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 font-label text-label-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary/50 dark:focus-visible:ring-dark-primary/50";

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className={cn("font-label text-label-sm uppercase tracking-wide", MUTED)}>
        {label}
      </dt>
      <dd className="mt-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface truncate">
        {value}
      </dd>
    </div>
  );
}

function RuntimeTile({ runtime }: { runtime: HostRuntimeView }) {
  const toneClass =
    runtime.tone === "ok"
      ? "bg-success-container text-on-success-container"
      : runtime.tone === "warn"
        ? "bg-warning-container text-on-warning-container"
        : "bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant";

  return (
    <li
      className={cn(
        "rounded-xl border px-3.5 py-3 min-w-0",
        runtime.tone === "warn"
          ? "border-warning/40 bg-warning-container/35"
          : "border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-low/70 dark:bg-dark-surface-container-low/50",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
          {runtime.label}
        </p>
        <span
          className={cn(
            "inline-flex items-center rounded-full px-2 py-0.5 font-label text-label-sm",
            toneClass,
          )}
        >
          {runtime.healthLabel}
        </span>
      </div>
      <p
        className={cn("mt-1.5 font-code text-code-sm truncate", MUTED)}
        title={runtime.model}
      >
        {runtime.model}
      </p>
    </li>
  );
}

export default function ProfileDashboard() {
  const {
    user,
    status,
    metrics,
    routing,
    statusLabel,
    setParamsPanelOpen,
    setRoutingOpen,
    refreshMeta,
    logout,
  } = useApp();
  const identity = profileView(user);
  const runtimes = hostRuntimeViews(status);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const admin = isAdminRole(user?.role);
  const runtimesUp = runtimes.filter((item) => item.health === "up").length;

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refreshMeta();
    } finally {
      setRefreshing(false);
    }
  }

  function openRouting() {
    setParamsPanelOpen(false);
    setRoutingOpen(true);
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="w-full max-w-6xl px-5 sm:px-8 pt-5 pb-8 flex flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-light-outline-variant/50 dark:border-dark-outline-variant/50 pb-4">
          <div className="min-w-0 sb-fade-in">
            <p
              className={cn(
                "font-label text-label-sm uppercase tracking-wide",
                MUTED,
              )}
            >
              Workspace
            </p>
            <h1 className="font-headline text-display-md text-light-on-surface dark:text-dark-on-surface tracking-tight">
              Profile
            </h1>
            <p className={cn("font-body text-body-sm mt-1 max-w-xl text-balance-pretty", MUTED)}>
              Your account, appearance, and saved routing for this workspace.
            </p>
          </div>
          <button
            type="button"
            className={cn(
              ACTION,
              "border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface/80 dark:bg-dark-surface/60 text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container",
            )}
            aria-haspopup="dialog"
            onClick={() => setSignOutOpen(true)}
          >
            Sign out
          </button>
        </header>

        <section className={CARD} aria-labelledby="profile-identity-heading">
          <div className="flex flex-wrap items-start gap-4">
            <span
              className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft font-headline text-xl"
              aria-hidden
            >
              {identity.initial}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="profile-identity-heading"
                  className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface tracking-tight truncate"
                >
                  {identity.username}
                </h2>
                <Badge variant="lightPrimary">{identity.roleLabel}</Badge>
              </div>
              <p className={cn("mt-1 font-body text-body-sm", MUTED)}>
                {hostStatusPhrase(statusLabel)}
                {status
                  ? ` · ${runtimesUp} of ${runtimes.length} runtimes up`
                  : ""}
              </p>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Fact label="Member since" value={identity.createdLabel} />
            <Fact label="Last sign-in" value={identity.lastLoginLabel} />
          </dl>
          <p className={cn("mt-4 font-body text-body-sm text-balance-pretty", MUTED)}>
            This browser stays signed in with a session cookie. {passwordHelp(user?.role)}
            {admin ? (
              <>
                {" "}
                <Link
                  href="/admin/users"
                  className="font-label text-light-primary dark:text-dark-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary/50 rounded-sm"
                >
                  Open Users
                </Link>
              </>
            ) : null}
          </p>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <section className={CARD} aria-labelledby="profile-appearance-heading">
            <h2
              id="profile-appearance-heading"
              className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface"
            >
              Appearance
            </h2>
            <p className={cn("mt-1 mb-3 font-body text-body-sm", MUTED)}>
              Color theme and light or dark mode stay on this browser.
            </p>
            <ColorThemePicker variant="inline" />
          </section>

          <section className={CARD} aria-labelledby="profile-routing-heading">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="min-w-0">
                <h2
                  id="profile-routing-heading"
                  className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Saved routing
                </h2>
                <p className={cn("mt-1 font-body text-body-sm", MUTED)}>
                  Defaults used the next time you send a chat.
                </p>
              </div>
              <button
                type="button"
                className={cn(
                  ACTION,
                  "shrink-0 border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface/80 dark:bg-dark-surface/60 hover:bg-light-surface-container dark:hover:bg-dark-surface-container",
                )}
                aria-haspopup="dialog"
                onClick={openRouting}
              >
                Edit routing
              </button>
            </div>
            <dl className="grid grid-cols-1 gap-3">
              <Fact label="Where it runs" value={routeLabel(routing.route)} />
              <Fact label="Answer style" value={profileLabel(routing.profile)} />
              <Fact
                label="Sampling"
                value={samplingSummary(
                  routing.temperature,
                  routing.max_completion_tokens,
                )}
              />
            </dl>
          </section>
        </div>

        <section className={CARD} aria-labelledby="profile-host-heading">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h2
                id="profile-host-heading"
                className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface"
              >
                Host status
              </h2>
              <p className={cn("mt-1 font-body text-body-sm", MUTED)}>
                Local and cloud runtimes available to this workspace.
              </p>
            </div>
            <button
              type="button"
              className={cn(
                ACTION,
                "border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface/80 dark:bg-dark-surface/60 hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-60",
              )}
              onClick={() => void onRefresh()}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>

          {!status && statusLabel === "offline" ? (
            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
              aria-busy="true"
              aria-label="Loading host status"
            >
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : !status ? (
            <Alert variant="lightwarning">
              <AlertTitle>Status unavailable</AlertTitle>
              <AlertDescription>
                Host status did not load. Refresh to try again.
              </AlertDescription>
            </Alert>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {runtimes.map((runtime) => (
                <RuntimeTile key={runtime.id} runtime={runtime} />
              ))}
            </ul>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pt-3">
            <p className={cn("font-body text-body-sm tabular-nums", MUTED)}>
              {usageSummary(metrics)}
            </p>
            <Link
              href="/usage"
              className={cn(
                ACTION,
                "border border-light-outline-variant/70 dark:border-dark-outline-variant/70 hover:bg-light-surface-container dark:hover:bg-dark-surface-container",
              )}
            >
              View usage
            </Link>
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={signOutOpen}
        kind="sign-out"
        busy={signingOut}
        onOpenChange={(open) => {
          if (!signingOut) setSignOutOpen(open);
        }}
        onConfirm={() => {
          setSigningOut(true);
          void logout().finally(() => {
            setSigningOut(false);
            setSignOutOpen(false);
          });
        }}
      />
    </div>
  );
}
