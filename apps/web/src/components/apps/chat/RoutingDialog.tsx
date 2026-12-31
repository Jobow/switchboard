"use client";

import { FormEvent, useEffect, useState } from "react";
import { useApp } from "@/context/AppContext";
import type { RoutingSettings } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import RoutingControls from "./RoutingControls";

function StatusPill({ up, label }: { up: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label text-label-sm ${
        up
          ? "bg-success-container text-on-success-container"
          : "bg-warning-container text-on-warning-container"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${up ? "bg-success" : "bg-warning"}`}
      />
      {label}
    </span>
  );
}

export default function RoutingDialog() {
  const { routingOpen, setRoutingOpen, routing, saveRouting, status } =
    useApp();
  const [draft, setDraft] = useState<RoutingSettings>(routing);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!routingOpen) return;
    setDraft(routing);
    setError(null);
  }, [routingOpen, routing]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await saveRouting(draft);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setRoutingOpen(false);
  }

  return (
    <Dialog open={routingOpen} onOpenChange={setRoutingOpen}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto p-0 gap-0">
        <form onSubmit={onSubmit}>
          <DialogHeader className="sticky top-0 z-10 border-b border-light-outline-variant/70 bg-light-surface px-6 py-4 dark:border-dark-outline-variant/70 dark:bg-dark-surface">
            <DialogTitle>Routing settings</DialogTitle>
            <DialogDescription>
              Choose Auto, a local runtime, or cloud. Saved for your account and
              applied to every message.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-5 p-6">
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-2 rounded-lg border border-light-outline-variant/70 bg-light-surface-container-low p-3 dark:border-dark-outline-variant/70 dark:bg-dark-surface-container-low">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                    Ollama
                  </span>
                  <StatusPill
                    up={Boolean(status?.ollama.up)}
                    label={status?.ollama.up ? "Online" : "Offline"}
                  />
                </div>
                <span className="font-code text-code-md">
                  {status?.ollama.model || "unavailable"}
                </span>
              </div>
              <div className="flex flex-col gap-2 rounded-lg border border-light-outline-variant/70 bg-light-surface-container-low p-3 dark:border-dark-outline-variant/70 dark:bg-dark-surface-container-low">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                    Unsloth
                  </span>
                  <StatusPill
                    up={Boolean(status?.unsloth?.up)}
                    label={status?.unsloth?.up ? "Online" : "Offline"}
                  />
                </div>
                <span className="font-code text-code-md">
                  {status?.unsloth?.model || "unavailable"}
                </span>
              </div>
              <div className="flex flex-col gap-2 rounded-lg border border-light-outline-variant/70 bg-light-surface-container-low p-3 dark:border-dark-outline-variant/70 dark:bg-dark-surface-container-low">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm uppercase text-light-on-surface-variant">
                    Cloud model
                  </span>
                  <StatusPill
                    up={Boolean(status?.cloud.up)}
                    label={
                      !status?.cloud.configured
                        ? "Not configured"
                        : status.cloud.up
                          ? "Online"
                          : "Offline"
                    }
                  />
                </div>
                <span className="font-code text-code-md">
                  {status?.cloud.model || "unavailable"}
                </span>
              </div>
            </section>

            <RoutingControls
              value={draft}
              busy={busy}
              layout="dialog"
              onChange={setDraft}
            />

            {error ? (
              <Alert variant="lighterror">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter className="sticky bottom-0 border-t border-light-outline-variant/70 bg-light-surface px-6 py-4 dark:border-dark-outline-variant/70 dark:bg-dark-surface">
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => setRoutingOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="rounded-xl" disabled={busy}>
              {busy ? "Saving…" : "Save routing"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
