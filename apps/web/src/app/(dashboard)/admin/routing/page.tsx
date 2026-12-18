"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

type RoutingDoc = {
  source?: string;
  local_backend?: string;
  ollama?: { model?: string; base_url?: string };
  cloud?: { model?: string; base_url?: string };
  policy?: {
    local_first?: boolean;
    cloud_score_threshold?: number;
    max_local_chars?: number;
    history_weight?: number;
    max_completion_tokens?: number;
    cues?: string[];
  };
  timeouts?: {
    ollama_seconds?: number;
    cloud_seconds?: number;
    status_seconds?: number;
    route_deadline_seconds?: number;
    local_ttft_seconds?: number;
  };
  profiles?: Record<
    string,
    {
      system_prompt?: string;
      temperature?: number;
      max_completion_tokens?: number;
    }
  >;
  restart_required_fields?: string[];
};

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Routing" },
];

export default function AdminRoutingPage() {
  const { token } = useApp();
  const { showToast } = useToast();
  const [doc, setDoc] = useState<RoutingDoc | null>(null);
  const [cuesText, setCuesText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch("/admin/routing", token);
    if (!res.ok) return;
    const body = await res.json();
    const data = body.data as RoutingDoc;
    setDoc(data);
    setCuesText((data.policy?.cues || []).join("\n"));
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!doc) return;
    setBusy(true);
    const cues = cuesText
      .split(/\n|,/)
      .map((c) => c.trim())
      .filter(Boolean);
    const payload = {
      local_backend: doc.local_backend,
      ollama: { model: doc.ollama?.model },
      cloud: { model: doc.cloud?.model },
      policy: { ...doc.policy, cues },
      timeouts: doc.timeouts,
      profiles: doc.profiles,
    };
    const res = await apiFetch("/admin/routing", token, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      showToast(typeof body.detail === "string" ? body.detail : "Save failed");
      return;
    }
    const body = await res.json();
    setDoc(body.data);
    setCuesText((body.data.policy?.cues || []).join("\n"));
    showToast("Routing saved");
  }

  async function onReset() {
    setBusy(true);
    const res = await apiFetch("/admin/routing/reset", token, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      showToast("Reset failed");
      return;
    }
    const body = await res.json();
    setDoc(body.data);
    setCuesText((body.data.policy?.cues || []).join("\n"));
    showToast("Restored TOML defaults");
  }

  if (!doc) {
    return <div className="text-sm text-darklink">Loading routing…</div>;
  }

  const policy = doc.policy || {};
  const timeouts = doc.timeouts || {};
  const profiles = doc.profiles || {};

  return (
    <form onSubmit={onSave}>
      <BreadcrumbComp title="Routing" items={BCrumb} />

      <div className="grid gap-6 grid-cols-1 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <CardBox>
            <h5 className="card-title">Strategy</h5>
            <p className="text-sm text-darklink mt-1 mb-6">
              Source: <span className="font-medium text-ld">{doc.source || "toml"}</span>
            </p>
            <div className="flex flex-col gap-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="local-first">Local first</Label>
                  <p className="text-xs text-darklink mt-1">
                    Skip cloud escalate when local can answer.
                  </p>
                </div>
                <Switch
                  id="local-first"
                  checked={Boolean(policy.local_first)}
                  onCheckedChange={(checked) =>
                    setDoc({
                      ...doc,
                      policy: { ...policy, local_first: checked },
                    })
                  }
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="cloud-score">Cloud score threshold</Label>
                  <Input
                    id="cloud-score"
                    className="mt-2"
                    type="number"
                    min={1}
                    value={policy.cloud_score_threshold ?? 4}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        policy: {
                          ...policy,
                          cloud_score_threshold: Number(e.target.value),
                        },
                      })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="max-local">Max local chars</Label>
                  <Input
                    id="max-local"
                    className="mt-2"
                    type="number"
                    min={1}
                    value={policy.max_local_chars ?? 1200}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        policy: {
                          ...policy,
                          max_local_chars: Number(e.target.value),
                        },
                      })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="history-weight">History weight</Label>
                  <Input
                    id="history-weight"
                    className="mt-2"
                    type="number"
                    min={0}
                    value={policy.history_weight ?? 1}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        policy: {
                          ...policy,
                          history_weight: Number(e.target.value),
                        },
                      })
                    }
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="cues">Cues (one per line)</Label>
                <Textarea
                  id="cues"
                  className="mt-2 min-h-[120px] font-mono text-sm"
                  value={cuesText}
                  onChange={(e) => setCuesText(e.target.value)}
                />
              </div>
            </div>
          </CardBox>

          <CardBox>
            <h5 className="card-title">Models</h5>
            <div className="mt-6 grid sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="ollama-model">Ollama model</Label>
                <Input
                  id="ollama-model"
                  className="mt-2"
                  value={doc.ollama?.model || ""}
                  onChange={(e) =>
                    setDoc({
                      ...doc,
                      ollama: { ...doc.ollama, model: e.target.value },
                    })
                  }
                />
                <p className="text-xs text-darklink mt-2">{doc.ollama?.base_url}</p>
              </div>
              <div>
                <Label htmlFor="cloud-model">Cloud model</Label>
                <Input
                  id="cloud-model"
                  className="mt-2"
                  value={doc.cloud?.model || ""}
                  onChange={(e) =>
                    setDoc({
                      ...doc,
                      cloud: { ...doc.cloud, model: e.target.value },
                    })
                  }
                />
                <p className="text-xs text-darklink mt-2">{doc.cloud?.base_url}</p>
              </div>
            </div>
          </CardBox>
        </div>

        <div className="flex flex-col gap-6">
          <CardBox>
            <h5 className="card-title">Timeouts</h5>
            <div className="mt-6 grid sm:grid-cols-2 gap-4">
              {(
                [
                  ["ollama_seconds", "Ollama"],
                  ["cloud_seconds", "Cloud"],
                  ["local_ttft_seconds", "Local TTFT"],
                  ["route_deadline_seconds", "Deadline"],
                  ["status_seconds", "Status"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <Label htmlFor={key}>{label}</Label>
                  <Input
                    id={key}
                    className="mt-2"
                    type="number"
                    min={1}
                    value={timeouts[key] ?? 1}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        timeouts: {
                          ...timeouts,
                          [key]: Number(e.target.value),
                        },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </CardBox>

          <CardBox>
            <h5 className="card-title">Advanced</h5>
            <div className="mt-6">
              <Label>Local backend</Label>
              <Select
                value={doc.local_backend || "ollama"}
                onValueChange={(value) =>
                  setDoc({ ...doc, local_backend: value })
                }
              >
                <SelectTrigger className="mt-2 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ollama">ollama</SelectItem>
                  <SelectItem value="unsloth">unsloth</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-darklink mt-2">
                Changing local backend may require an API restart.
              </p>
            </div>
          </CardBox>
        </div>
      </div>

      <div className="mt-6 grid gap-6">
        {Object.entries(profiles).map(([name, profile]) => (
          <CardBox key={name}>
            <h5 className="card-title capitalize">{name} profile</h5>
            <div className="mt-6 flex flex-col gap-4">
              <div>
                <Label htmlFor={`${name}-prompt`}>System prompt</Label>
                <Textarea
                  id={`${name}-prompt`}
                  className="mt-2 min-h-[100px]"
                  value={profile.system_prompt || ""}
                  onChange={(e) =>
                    setDoc({
                      ...doc,
                      profiles: {
                        ...profiles,
                        [name]: { ...profile, system_prompt: e.target.value },
                      },
                    })
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={`${name}-temp`}>Temperature</Label>
                  <Input
                    id={`${name}-temp`}
                    className="mt-2"
                    type="number"
                    step="0.1"
                    min={0}
                    max={2}
                    value={profile.temperature ?? 0.4}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        profiles: {
                          ...profiles,
                          [name]: {
                            ...profile,
                            temperature: Number(e.target.value),
                          },
                        },
                      })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor={`${name}-tokens`}>Max tokens</Label>
                  <Input
                    id={`${name}-tokens`}
                    className="mt-2"
                    type="number"
                    min={1}
                    value={profile.max_completion_tokens ?? 128}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        profiles: {
                          ...profiles,
                          [name]: {
                            ...profile,
                            max_completion_tokens: Number(e.target.value),
                          },
                        },
                      })
                    }
                  />
                </div>
              </div>
            </div>
          </CardBox>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 mt-6">
        <Button type="submit" disabled={busy}>
          <Icon icon="solar:diskette-outline" height={18} />
          Save routing
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void onReset()}
        >
          Reset to TOML
        </Button>
      </div>
    </form>
  );
}
