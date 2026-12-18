"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

type HostDoc = {
  source?: string;
  rate_limit?: { requests_per_minute?: number };
  concurrency?: { local_inflight?: number; cloud_inflight?: number };
  audit?: { log_prompts?: boolean; dir?: string };
  auth?: { enabled?: boolean };
};

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Host" },
];

export default function AdminHostPage() {
  const { token } = useApp();
  const { showToast } = useToast();
  const [doc, setDoc] = useState<HostDoc | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch("/admin/host", token);
    if (!res.ok) return;
    const body = await res.json();
    setDoc(body.data as HostDoc);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!doc) return;
    setBusy(true);
    const res = await apiFetch("/admin/host", token, {
      method: "PUT",
      body: JSON.stringify({
        rate_limit: doc.rate_limit,
        concurrency: doc.concurrency,
        audit: { log_prompts: doc.audit?.log_prompts },
      }),
    });
    setBusy(false);
    if (!res.ok) {
      showToast("Save failed");
      return;
    }
    const body = await res.json();
    setDoc(body.data);
    showToast("Host settings saved");
  }

  if (!doc) {
    return <div className="text-sm text-darklink">Loading host…</div>;
  }

  return (
    <form onSubmit={onSave} className="max-w-3xl">
      <BreadcrumbComp title="Host" items={BCrumb} />

      <CardBox>
        <h5 className="card-title">Host operations</h5>
        <p className="text-sm text-darklink mt-1 mb-6">
          Rate limits and concurrency. Secrets stay in environment variables.
          Source: <span className="font-medium text-ld">{doc.source}</span>
        </p>

        <div className="flex flex-col gap-6">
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
          </div>

          <div className="grid grid-cols-2 gap-4">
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
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="log-prompts">Log prompts in audit</Label>
              <p className="text-xs text-darklink mt-1">
                Audit dir: {doc.audit?.dir || "—"}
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

          <p className="text-sm text-darklink">
            Auth enabled (TOML/env): {doc.auth?.enabled ? "yes" : "no"}
          </p>

          <div>
            <Button type="submit" disabled={busy}>
              <Icon icon="solar:diskette-outline" height={18} />
              Save host
            </Button>
          </div>
        </div>
      </CardBox>
    </form>
  );
}
