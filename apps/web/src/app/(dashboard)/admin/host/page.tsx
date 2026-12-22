"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiFetch, isAdminRole } from "@/lib/api";
import {
  ATTACH_MAX_BYTES,
  ATTACH_MAX_BYTES_CAP,
  ATTACH_MIN_BYTES,
} from "@/lib/attachments";
import { adminErrorMessage } from "@/lib/adminErrors";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

type HostDoc = {
  source?: string;
  rate_limit?: { requests_per_minute?: number };
  concurrency?: { local_inflight?: number; cloud_inflight?: number };
  audit?: { log_prompts?: boolean; dir?: string };
  auth?: { enabled?: boolean };
  uploads?: { max_bytes?: number };
};

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Host" },
];

export default function AdminHostPage() {
  const { token, user, refreshMeta } = useApp();
  const { showToast } = useToast();
  const [doc, setDoc] = useState<HostDoc | null>(null);
  const [baseline, setBaseline] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const canMutate = isAdminRole(user?.role);
  const locked = busy || !canMutate;
  const dirty = Boolean(doc) && JSON.stringify(doc) !== baseline;

  const applyDoc = useCallback((next: HostDoc) => {
    setDoc(next);
    setBaseline(JSON.stringify(next));
    setLoadError(null);
  }, []);

  const load = useCallback(async () => {
    const res = await apiFetch("/admin/host", token);
    if (!res.ok) {
      setLoadError(await adminErrorMessage(res, "Could not load host settings."));
      return;
    }
    const body = await res.json();
    applyDoc(body.data as HostDoc);
  }, [applyDoc, token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!doc || !canMutate) return;
    setBusy(true);
    try {
      const res = await apiFetch("/admin/host", token, {
        method: "PUT",
        body: JSON.stringify({
          rate_limit: doc.rate_limit,
          concurrency: doc.concurrency,
          audit: { log_prompts: doc.audit?.log_prompts },
          uploads: {
            max_bytes: doc.uploads?.max_bytes ?? ATTACH_MAX_BYTES,
          },
        }),
      });
      if (!res.ok) {
        showToast(await adminErrorMessage(res, "Save failed"));
        return;
      }
      const body = await res.json();
      applyDoc(body.data as HostDoc);
      await refreshMeta();
      showToast("Host settings saved");
    } catch {
      showToast("Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function onReset() {
    if (!canMutate) return;
    setBusy(true);
    try {
      const res = await apiFetch("/admin/host/reset", token, { method: "POST" });
      if (!res.ok) {
        showToast(await adminErrorMessage(res, "Reset failed"));
        return;
      }
      const body = await res.json();
      applyDoc(body.data as HostDoc);
      await refreshMeta();
      showToast("Restored TOML defaults");
    } catch {
      showToast("Reset failed");
    } finally {
      setBusy(false);
    }
  }

  if (!doc) {
    return (
      <>
        <BreadcrumbComp
          title="Host"
          subtitle="Rate limits, upload size, concurrency caps, and audit behavior for this Switchboard host."
          items={BCrumb}
        />
        <CardBox className="max-w-4xl border border-border/60">
          {loadError ? (
            <p className="py-6 text-sm text-error">{loadError}</p>
          ) : (
            <div className="flex items-center gap-2 text-sm text-darklink py-6">
              <Icon icon="solar:refresh-linear" height={18} className="animate-spin" />
              Loading host settings…
            </div>
          )}
        </CardBox>
      </>
    );
  }

  return (
    <form onSubmit={onSave}>
      <BreadcrumbComp
        title="Host"
        subtitle="Rate limits, upload size, concurrency caps, and audit behavior. Secrets stay in environment variables."
        items={BCrumb}
        actions={
          <Badge variant="lightInfo">Source · {doc.source || "toml"}</Badge>
        }
      />

      {!canMutate ? (
        <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-darklink max-w-4xl">
          <Icon icon="solar:info-circle-linear" height={18} className="shrink-0" />
          <span>Operators can view host settings. Only admins can save changes.</span>
        </div>
      ) : null}

      <fieldset disabled={locked} className="min-w-0 border-0 p-0 m-0 max-w-4xl">
        <div className="flex flex-col gap-6">
          <CardBox className="border border-border/60">
            <h5 className="card-title">Throughput &amp; concurrency</h5>
            <p className="text-sm text-darklink mt-1 mb-6">
              Guard local GPU and cloud backends against burst traffic.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <Label htmlFor="rpm">Requests per minute</Label>
                <Input
                  id="rpm"
                  className="mt-2"
                  type="number"
                  min={1}
                  value={doc.rate_limit?.requests_per_minute ?? 30}
                  onChange={(e) =>
                    setDoc({
                      ...doc,
                      rate_limit: { requests_per_minute: Number(e.target.value) },
                    })
                  }
                />
                <p className="text-xs text-darklink mt-1.5">
                  Per-client sliding window limit.
                </p>
              </div>

              <div>
                <Label htmlFor="local-inflight">Local inflight</Label>
                <Input
                  id="local-inflight"
                  className="mt-2"
                  type="number"
                  min={1}
                  value={doc.concurrency?.local_inflight ?? 1}
                  onChange={(e) =>
                    setDoc({
                      ...doc,
                      concurrency: {
                        ...doc.concurrency,
                        local_inflight: Number(e.target.value),
                      },
                    })
                  }
                />
                <p className="text-xs text-darklink mt-1.5">
                  Max parallel local GPU requests.
                </p>
              </div>

              <div>
                <Label htmlFor="cloud-inflight">Cloud inflight</Label>
                <Input
                  id="cloud-inflight"
                  className="mt-2"
                  type="number"
                  min={1}
                  value={doc.concurrency?.cloud_inflight ?? 4}
                  onChange={(e) =>
                    setDoc({
                      ...doc,
                      concurrency: {
                        ...doc.concurrency,
                        cloud_inflight: Number(e.target.value),
                      },
                    })
                  }
                />
                <p className="text-xs text-darklink mt-1.5">
                  Max parallel cloud API calls.
                </p>
              </div>
            </div>
          </CardBox>

          <CardBox className="border border-border/60">
            <h5 className="card-title">Attachments</h5>
            <p className="text-sm text-darklink mt-1 mb-6">
              Cap how large a chat upload can be. Chat uses this limit immediately
              after save.
            </p>
            <div className="max-w-xs">
              <Label htmlFor="upload-kb">Max upload size (KB)</Label>
              <Input
                id="upload-kb"
                className="mt-2"
                type="number"
                min={ATTACH_MIN_BYTES / 1024}
                max={ATTACH_MAX_BYTES_CAP / 1024}
                step={1}
                value={Math.round(
                  (doc.uploads?.max_bytes ?? ATTACH_MAX_BYTES) / 1024,
                )}
                onChange={(e) =>
                  setDoc({
                    ...doc,
                    uploads: {
                      max_bytes: Math.round(Number(e.target.value) * 1024),
                    },
                  })
                }
              />
              <p className="text-xs text-darklink mt-1.5">
                Allowed range {ATTACH_MIN_BYTES / 1024}–{ATTACH_MAX_BYTES_CAP / 1024}{" "}
                KB. Default is 512 KB.
              </p>
            </div>
          </CardBox>

          <CardBox className="border border-border/60">
            <h5 className="card-title">Audit &amp; security</h5>
            <p className="text-sm text-darklink mt-1 mb-5">
              Control what gets recorded on disk and verify host authentication status.
            </p>

            <div className="flex flex-col divide-y divide-border/70">
              <div className="flex items-center justify-between gap-4 pb-4">
                <div>
                  <Label htmlFor="log-prompts">Log prompts in audit</Label>
                  <p className="text-xs text-darklink mt-1">
                    Audit directory:{" "}
                    <code className="font-mono text-dark dark:text-white">
                      {doc.audit?.dir || "—"}
                    </code>
                  </p>
                </div>
                <Switch
                  id="log-prompts"
                  checked={Boolean(doc.audit?.log_prompts)}
                  onCheckedChange={(checked) =>
                    setDoc({
                      ...doc,
                      audit: { ...doc.audit, log_prompts: checked },
                    })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 pt-4">
                <div>
                  <p className="text-sm font-medium text-dark dark:text-white">
                    Host authentication
                  </p>
                  <p className="text-xs text-darklink mt-0.5">
                    Configured via TOML / environment variables (read-only here).
                  </p>
                </div>
                <Badge variant={doc.auth?.enabled ? "lightSuccess" : "lightWarning"}>
                  {doc.auth?.enabled ? "Enabled" : "Disabled"}
                </Badge>
              </div>
            </div>

            {canMutate ? (
              <div className="mt-6 pt-5 border-t border-border/70 flex items-center gap-3">
                <Button type="submit" className="rounded-xl" disabled={busy || !dirty}>
                  <Icon
                    icon={busy ? "solar:refresh-linear" : "solar:diskette-outline"}
                    height={18}
                    className={busy ? "animate-spin" : ""}
                  />
                  {busy ? "Saving…" : dirty ? "Save host" : "Saved"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  disabled={busy}
                  onClick={() => void onReset()}
                >
                  Reset to TOML
                </Button>
              </div>
            ) : null}
          </CardBox>
        </div>
      </fieldset>
    </form>
  );
}
