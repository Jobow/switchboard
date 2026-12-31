"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import AdminPageHeader from "../layout/AdminPageHeader";
import CardBox from "@/components/shared/CardBox";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import {
  MAX_INFLIGHT,
  ollamaParallelLabel,
  overflowHelp,
  slotCountLabel,
  slotMismatchMessage,
} from "@/lib/hostConcurrency";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

type HostLive = {
  local_inflight?: number;
  local_in_use?: number;
  cloud_inflight?: number;
  cloud_in_use?: number;
  ollama_num_parallel?: number | null;
  slots_match_ollama?: boolean;
};

type HostDoc = {
  source?: string;
  rate_limit?: { requests_per_minute?: number };
  concurrency?: {
    local_inflight?: number;
    cloud_inflight?: number;
    auto_overflow_when_busy?: boolean;
    auto_overflow_wait_seconds?: number;
  };
  audit?: { log_prompts?: boolean; dir?: string };
  auth?: { enabled?: boolean };
  uploads?: { max_bytes?: number };
  live?: HostLive;
};

function persistableHost(doc: HostDoc | null): string {
  if (!doc) return "";
  const { live: _live, ...rest } = doc;
  void _live;
  return JSON.stringify(rest);
}

export default function AdminHostPage() {
  const { token, user, refreshMeta } = useApp();
  const { showToast } = useToast();
  const [doc, setDoc] = useState<HostDoc | null>(null);
  const [baseline, setBaseline] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const canMutate = isAdminRole(user?.role);
  const locked = busy || !canMutate;
  const dirty = Boolean(doc) && persistableHost(doc) !== baseline;

  const applyDoc = useCallback((next: HostDoc) => {
    setDoc(next);
    setBaseline(persistableHost(next));
    setLoadError(null);
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await apiFetch("/admin/host", token, { signal });
        if (signal?.aborted) return;
        if (!res.ok) {
          setLoadError(await adminErrorMessage(res, "Could not load host settings."));
          return;
        }
        const body = await res.json();
        if (signal?.aborted) return;
        applyDoc(body.data as HostDoc);
      } catch {
        if (signal?.aborted) return;
        setLoadError("Could not load host settings.");
      }
    },
    [applyDoc, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const tick = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await apiFetch("/admin/host", token, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || !res.ok) return;
        const body = await res.json();
        if (controller.signal.aborted) return;
        const next = body.data as HostDoc;
        setDoc((current) => {
          if (!current) {
            setBaseline(persistableHost(next));
            setLoadError(null);
            return next;
          }
          return { ...current, live: next.live };
        });
      } catch {
        /* keep the last occupancy snapshot if a poll fails */
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, 5000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [token]);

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
      <div className="flex flex-col gap-4">
        <AdminPageHeader
          title="Host"
          subtitle="Local and cloud slots, overflow, upload size, rate limits, and audit behavior for this Switchboard host."
        />
        <CardBox>
          {loadError ? (
            <Alert variant="lighterror">
              <AlertDescription>{loadError}</AlertDescription>
            </Alert>
          ) : (
            <div className="flex items-center gap-2 text-sm text-darklink py-4">
              <Icon icon="solar:refresh-linear" height={18} className="animate-spin" />
              Loading host settings…
            </div>
          )}
        </CardBox>
      </div>
    );
  }

  return (
    <form onSubmit={onSave} className="flex flex-col gap-4">
      <AdminPageHeader
        title="Host"
        subtitle="Local and cloud slots, overflow, upload size, rate limits, and audit behavior. Secrets stay in environment variables."
        actions={
          <>
            <Badge variant="lightInfo">Source · {doc.source || "toml"}</Badge>
            {canMutate ? (
              <>
                <Button type="submit" size="sm" className="rounded-xl" disabled={busy || !dirty}>
                  {busy ? "Saving…" : dirty ? "Save host" : "Saved"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-xl"
                  disabled={busy}
                  onClick={() => setResetOpen(true)}
                >
                  Reset to TOML
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {!canMutate ? (
        <Alert variant="lightinfo">
          <AlertDescription>
            Operators can view host settings. Only admins can save changes.
          </AlertDescription>
        </Alert>
      ) : null}

      <fieldset disabled={locked} className="min-w-0 border-0 p-0 m-0">
        <div className="grid gap-3 xl:grid-cols-3 items-start">
          <CardBox>
            <h2 className="font-title text-title-md">Local and cloud slots</h2>
            <p className="text-sm text-darklink mt-1 mb-3">
              How many chats this host can run at once. Keep local slots equal
              to Ollama parallel so teammates do not wait inside Ollama.
            </p>

            <div
              className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3"
              aria-live="polite"
            >
              <div className="rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 px-3 py-2">
                <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                  Local now
                </p>
                <p className="mt-1 font-code text-code-sm" data-testid="local-occupancy">
                  {slotCountLabel(doc.live?.local_in_use, doc.live?.local_inflight)}
                </p>
              </div>
              <div className="rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 px-3 py-2">
                <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                  Cloud now
                </p>
                <p className="mt-1 font-code text-code-sm" data-testid="cloud-occupancy">
                  {slotCountLabel(doc.live?.cloud_in_use, doc.live?.cloud_inflight)}
                </p>
              </div>
              <div className="rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 px-3 py-2">
                <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                  Ollama parallel
                </p>
                <p className="mt-1 font-code text-code-sm" data-testid="ollama-parallel">
                  {ollamaParallelLabel(doc.live?.ollama_num_parallel)}
                </p>
              </div>
            </div>

            {slotMismatchMessage(
              doc.concurrency?.local_inflight,
              doc.live?.ollama_num_parallel,
            ) ? (
              <Alert variant="lightwarning" className="mb-4">
                <AlertDescription>
                  {slotMismatchMessage(
                    doc.concurrency?.local_inflight,
                    doc.live?.ollama_num_parallel,
                  )}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-4">
              <div>
                <Label htmlFor="rpm">Requests per minute</Label>
                <Input
                  id="rpm"
                  className="mt-2"
                  type="number"
                  min={1}
                  value={doc.rate_limit?.requests_per_minute ?? 30}
                  onChange={(e) =>
                    setDoc((current) =>
                      current
                        ? {
                            ...current,
                            rate_limit: {
                              requests_per_minute: Number(e.target.value),
                            },
                          }
                        : current,
                    )
                  }
                />
                <p className="text-xs text-darklink mt-1.5">
                  Per-client sliding window limit.
                </p>
              </div>

              <div>
                <Label htmlFor="local-inflight">Local slots</Label>
                <Input
                  id="local-inflight"
                  className="mt-2"
                  type="number"
                  min={1}
                  max={MAX_INFLIGHT}
                  aria-describedby="local-inflight-help"
                  value={doc.concurrency?.local_inflight ?? 4}
                  onChange={(e) =>
                    setDoc((current) =>
                      current
                        ? {
                            ...current,
                            concurrency: {
                              ...current.concurrency,
                              local_inflight: Number(e.target.value),
                            },
                          }
                        : current,
                    )
                  }
                />
                <p id="local-inflight-help" className="text-xs text-darklink mt-1.5">
                  Max parallel local GPU chats, 1–{MAX_INFLIGHT}. Keep this
                  equal to Ollama parallel. Changing Ollama itself still needs
                  scripts/host/set-ollama-parallel.ps1 on the Windows host,
                  then a Compose restart so this page can read the new count.
                </p>
              </div>

              <div>
                <Label htmlFor="cloud-inflight">Cloud slots</Label>
                <Input
                  id="cloud-inflight"
                  className="mt-2"
                  type="number"
                  min={1}
                  max={MAX_INFLIGHT}
                  value={doc.concurrency?.cloud_inflight ?? 4}
                  onChange={(e) =>
                    setDoc((current) =>
                      current
                        ? {
                            ...current,
                            concurrency: {
                              ...current.concurrency,
                              cloud_inflight: Number(e.target.value),
                            },
                          }
                        : current,
                    )
                  }
                />
                <p className="text-xs text-darklink mt-1.5">
                  Max parallel cloud API calls, 1–{MAX_INFLIGHT}.
                </p>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="auto-overflow">
                    Overflow to cloud when local is busy
                  </Label>
                  <p id="auto-overflow-help" className="text-xs text-darklink mt-1">
                    {overflowHelp(doc.concurrency?.auto_overflow_when_busy ?? true)}
                  </p>
                </div>
                <Switch
                  id="auto-overflow"
                  aria-describedby="auto-overflow-help"
                  disabled={locked}
                  checked={doc.concurrency?.auto_overflow_when_busy ?? true}
                  onCheckedChange={(checked) =>
                    setDoc((current) =>
                      current
                        ? {
                            ...current,
                            concurrency: {
                              ...current.concurrency,
                              auto_overflow_when_busy: checked,
                            },
                          }
                        : current,
                    )
                  }
                />
              </div>
            </div>
          </CardBox>

          <CardBox>
            <h2 className="font-title text-title-md">Attachments</h2>
            <p className="text-sm text-darklink mt-1 mb-3">
              Cap how large a chat upload can be. Chat uses this limit immediately
              after save.
            </p>
            <div>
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
            <div className="mt-4 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container/50 dark:bg-dark-surface-container/40 px-3 py-2">
              <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant">
                Chat uses
              </p>
              <p className="mt-1 font-code text-code-sm">
                {(doc.uploads?.max_bytes ?? ATTACH_MAX_BYTES).toLocaleString()} bytes
              </p>
              <p className="mt-1 text-xs text-darklink">
                Applies to the next chat upload after save.
              </p>
            </div>
          </CardBox>

          <CardBox>
            <h2 className="font-title text-title-md">Audit and security</h2>
            <p className="text-sm text-darklink mt-1 mb-3">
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

          </CardBox>
        </div>
      </fieldset>
      <ConfirmDialog
        open={resetOpen}
        kind="host-reset"
        busy={busy}
        onOpenChange={setResetOpen}
        onConfirm={() => {
          setResetOpen(false);
          void onReset();
        }}
      />
    </form>
  );
}
