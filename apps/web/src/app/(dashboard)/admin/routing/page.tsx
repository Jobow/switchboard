"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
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
import RoutingProfiles from "@/components/apps/admin/RoutingProfiles";
import RoutingSectionNav from "@/components/apps/admin/RoutingSectionNav";
import RoutingStatusBar from "@/components/apps/admin/RoutingStatusBar";
import RoutingUnslothFields from "@/components/apps/admin/RoutingUnslothFields";
import { apiFetch, isAdminRole } from "@/lib/api";
import {
  TIMEOUTS,
  restartSnapshot,
  snapshotOf,
  type RoutingDoc,
} from "@/lib/adminRouting";
import { joinCues, parseCues } from "@/lib/routingCues";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Routing" },
];

function FieldHint({ children }: { children: string }) {
  return <p className="mt-1 break-all text-xs text-darklink">{children}</p>;
}

export default function AdminRoutingPage() {
  const { token, user, status } = useApp();
  const { showToast } = useToast();
  const [doc, setDoc] = useState<RoutingDoc | null>(null);
  const [cuesText, setCuesText] = useState("");
  const [cueDraft, setCueDraft] = useState("");
  const [baseline, setBaseline] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedBackend, setSavedBackend] = useState("");
  const [savedRestart, setSavedRestart] = useState("");
  const [restartNote, setRestartNote] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState("chat");
  const canMutate = isAdminRole(user?.role);
  const locked = busy || !canMutate;

  const applyDoc = useCallback((data: RoutingDoc) => {
    const cues = joinCues(data.policy?.cues || []);
    setDoc(data);
    setCuesText(cues);
    setSavedBackend(String(data.local_backend || "ollama"));
    setSavedRestart(restartSnapshot(data));
    setBaseline(snapshotOf(data, cues));
    setLoadError(null);
    setProfileTab((current) => {
      const names = Object.keys(data.profiles || {});
      return names.includes(current) ? current : names[0] || "chat";
    });
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await apiFetch("/admin/routing", token, { signal });
        if (signal?.aborted) return;
        if (!res.ok) {
          setLoadError("Could not load routing settings.");
          return;
        }
        const body = await res.json();
        if (signal?.aborted) return;
        applyDoc(body.data as RoutingDoc);
      } catch {
        if (signal?.aborted) return;
        setLoadError("Could not load routing settings.");
      }
    },
    [applyDoc, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const cues = useMemo(() => parseCues(cuesText), [cuesText]);
  const dirty = Boolean(doc) && snapshotOf(doc as RoutingDoc, cuesText) !== baseline;
  const backendChanged =
    Boolean(doc) && String(doc?.local_backend || "ollama") !== savedBackend;
  const restartDirty = Boolean(doc) && restartSnapshot(doc as RoutingDoc) !== savedRestart;

  function addCue() {
    const next = parseCues(`${cuesText}\n${cueDraft}`);
    setCuesText(joinCues(next));
    setCueDraft("");
  }

  function removeCue(value: string) {
    setCuesText(joinCues(cues.filter((cue) => cue !== value)));
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!doc || !canMutate) return;
    setBusy(true);
    try {
      const payload = {
        local_backend: doc.local_backend,
        ollama: { model: doc.ollama?.model },
        cloud: { model: doc.cloud?.model },
        unsloth: doc.unsloth
          ? {
              model: doc.unsloth.model,
              hf_model: doc.unsloth.hf_model,
              load_in_4bit: doc.unsloth.load_in_4bit,
              max_seq_length: doc.unsloth.max_seq_length,
            }
          : undefined,
        policy: { ...doc.policy, cues },
        timeouts: doc.timeouts,
        profiles: doc.profiles,
      };
      const res = await apiFetch("/admin/routing", token, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        showToast(typeof body.detail === "string" ? body.detail : "Save failed");
        return;
      }
      const body = await res.json();
      const nextDoc = body.data as RoutingDoc;
      const restartChanged = restartSnapshot(nextDoc) !== savedRestart;
      const nextBackend = String(nextDoc.local_backend || "ollama");
      applyDoc(nextDoc);
      if (restartChanged) {
        const note =
          nextBackend !== savedBackend
            ? `Restart the API to apply local backend ${nextBackend}.`
            : "Restart the API to apply Unsloth load settings.";
        setRestartNote(note);
        showToast(note);
      } else {
        setRestartNote(null);
        showToast("Routing saved");
      }
    } catch {
      showToast("Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function onReset() {
    if (!canMutate) return;
    if (!window.confirm("Restore routing settings from switchboard.toml?")) return;
    setBusy(true);
    try {
      const res = await apiFetch("/admin/routing/reset", token, { method: "POST" });
      if (!res.ok) {
        showToast("Reset failed");
        return;
      }
      const body = await res.json();
      applyDoc(body.data as RoutingDoc);
      setRestartNote(null);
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
          title="Routing"
          subtitle="Configure auto-routing thresholds, local and cloud models, timeouts, and chat profiles."
          items={BCrumb}
        />
        <CardBox className="border border-border/60">
          {loadError ? (
            <p className="py-6 text-sm text-error">{loadError}</p>
          ) : (
            <div className="flex items-center gap-2 py-6 text-sm text-darklink">
              <Icon icon="solar:refresh-linear" height={18} className="animate-spin" />
              Loading routing policy…
            </div>
          )}
        </CardBox>
      </>
    );
  }

  const policy = doc.policy || {};
  const timeouts = doc.timeouts || {};
  const profiles = doc.profiles || {};
  const localName = doc.local_backend === "unsloth" ? "Unsloth" : "Ollama";
  const localModel =
    doc.local_backend === "unsloth" ? doc.unsloth?.model || "—" : doc.ollama?.model || "—";

  return (
    <form onSubmit={onSave} className="pb-[42vh]">
      <BreadcrumbComp
        title="Routing"
        subtitle="Decide when prompts stay on the local GPU and when they escalate to cloud."
        items={BCrumb}
        actions={
          <>
            <Badge variant="lightInfo">Source · {doc.source || "toml"}</Badge>
            {dirty ? <Badge variant="lightWarning">Unsaved changes</Badge> : null}
          </>
        }
      />

      {!canMutate ? (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-darklink">
          <Icon icon="solar:info-circle-linear" height={18} className="shrink-0" />
          <span>Operators can view routing. Only admins can save or reset it.</span>
        </div>
      ) : null}

      <RoutingStatusBar
        localName={localName}
        localFirst={Boolean(policy.local_first)}
        localModel={localModel}
        cloudModel={doc.cloud?.model || "—"}
        status={status}
      />

      {restartDirty || restartNote ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/45 bg-amber-50/90 px-4 py-3 text-sm font-medium text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <Icon icon="solar:danger-triangle-linear" height={18} className="mt-0.5 shrink-0" />
          <span>
            {restartNote ||
              (backendChanged
                ? `Saving will switch the local backend to ${doc.local_backend}. Restart the API afterward.`
                : "Unsloth load settings changed. Restart the API after saving.")}
          </span>
        </div>
      ) : null}

      <RoutingSectionNav />

      <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <div id="strategy" className="min-w-0 scroll-mt-20">
            <CardBox className="min-w-0 border border-border/60 !gap-3 !p-5">
              <div>
                <h5 className="card-title">Strategy</h5>
                <p className="mt-1 text-sm text-darklink">
                  Score, length, history, and cue words decide when Auto leaves the local GPU.
                </p>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 bg-muted/25 px-3 py-2">
                <div>
                  <Label htmlFor="local-first">Local first</Label>
                  <p className="text-xs text-darklink">
                    Stay local while the score is under the cloud threshold.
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
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="cloud-score">Cloud score threshold</Label>
                  <Input
                    id="cloud-score"
                    className="mt-1.5"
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
                  <FieldHint>Escalate at this score.</FieldHint>
                </div>
                <div>
                  <Label htmlFor="max-local">Max local chars</Label>
                  <Input
                    id="max-local"
                    className="mt-1.5"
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
                  <FieldHint>Longer prompts go to cloud.</FieldHint>
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="history-weight">History weight</Label>
                  <Input
                    id="history-weight"
                    className="mt-1.5"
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
                  <FieldHint>How strongly earlier turns raise the score.</FieldHint>
                </div>
              </div>
              <div>
                <Label htmlFor="cue-draft">Escalation cues</Label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {cues.map((cue) => (
                    <span
                      key={cue}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs"
                    >
                      {cue}
                      {canMutate ? (
                        <button
                          type="button"
                          className="text-darklink hover:text-error"
                          aria-label={`Remove cue ${cue}`}
                          onClick={() => removeCue(cue)}
                        >
                          ×
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
                {canMutate ? (
                  <div className="mt-2 flex gap-2">
                    <Input
                      id="cue-draft"
                      value={cueDraft}
                      placeholder="Add a cue, then press Enter"
                      onChange={(e) => setCueDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCue();
                        }
                      }}
                    />
                    <Button type="button" variant="outline" className="rounded-xl" onClick={addCue}>
                      Add
                    </Button>
                  </div>
                ) : null}
              </div>
            </CardBox>
          </div>

          <div id="models" className="min-w-0 scroll-mt-20">
            <CardBox className="min-w-0 border border-border/60 !gap-3 !p-5">
              <div>
                <h5 className="card-title">Models</h5>
                <p className="mt-1 text-sm text-darklink">
                  Choose the local backend first, then the model names each route uses.
                </p>
              </div>
              <div>
                <Label htmlFor="local-backend">Local backend</Label>
                <Select
                  value={doc.local_backend || "ollama"}
                  onValueChange={(value) => setDoc({ ...doc, local_backend: value })}
                >
                  <SelectTrigger id="local-backend" className="mt-1.5 w-full rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ollama">Ollama</SelectItem>
                    <SelectItem value="unsloth">Unsloth</SelectItem>
                  </SelectContent>
                </Select>
                <FieldHint>Switching backend needs an API restart.</FieldHint>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="ollama-model">Ollama model</Label>
                  <Input
                    id="ollama-model"
                    className="mt-1.5 font-mono text-sm"
                    value={doc.ollama?.model || ""}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        ollama: { ...doc.ollama, model: e.target.value },
                      })
                    }
                  />
                  {doc.ollama?.base_url ? <FieldHint>{doc.ollama.base_url}</FieldHint> : null}
                </div>
                <div>
                  <Label htmlFor="cloud-model">Cloud model</Label>
                  <Input
                    id="cloud-model"
                    className="mt-1.5 font-mono text-sm"
                    value={doc.cloud?.model || ""}
                    onChange={(e) =>
                      setDoc({
                        ...doc,
                        cloud: { ...doc.cloud, model: e.target.value },
                      })
                    }
                  />
                  {doc.cloud?.base_url ? <FieldHint>{doc.cloud.base_url}</FieldHint> : null}
                </div>
              </div>
              {doc.local_backend === "unsloth" ? (
                <RoutingUnslothFields
                  unsloth={doc.unsloth}
                  onChange={(unsloth) => setDoc({ ...doc, unsloth })}
                />
              ) : null}
            </CardBox>
          </div>

        </div>

        <div id="timeouts" className="mt-4 min-w-0 scroll-mt-20">
          <CardBox className="border border-border/60 !gap-3 !p-5">
            <div>
              <h5 className="card-title">Timeouts</h5>
              <p className="mt-1 text-sm text-darklink">All values are in seconds.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {TIMEOUTS.map(([key, label, hint]) => (
                <div key={key}>
                  <Label htmlFor={key}>{label}</Label>
                  <Input
                    id={key}
                    className="mt-1.5"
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
                  <FieldHint>{hint}</FieldHint>
                </div>
              ))}
            </div>
          </CardBox>
        </div>

        <div className="mt-4">
          <RoutingProfiles
            profiles={profiles}
            profileTab={profileTab}
            defaultMaxTokens={policy.max_completion_tokens ?? 128}
            onTabChange={setProfileTab}
            onDefaultMaxTokens={(value) =>
              setDoc({
                ...doc,
                policy: { ...policy, max_completion_tokens: value },
              })
            }
            onChange={(name, next) =>
              setDoc({
                ...doc,
                profiles: { ...profiles, [name]: next },
              })
            }
          />
        </div>
      </fieldset>

      {canMutate ? (
        <div className="sticky bottom-0 z-10 mt-4 -mx-4 border-t border-border/80 bg-lightgray/95 px-4 py-3 backdrop-blur dark:bg-dark/95 sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" className="rounded-xl" disabled={busy || !dirty}>
              <Icon
                icon={busy ? "solar:refresh-linear" : "solar:diskette-outline"}
                height={18}
                className={busy ? "animate-spin" : ""}
              />
              {busy ? "Saving…" : "Save routing"}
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
            <p className="text-xs text-darklink">
              {dirty ? "You have unsaved routing changes." : "All routing changes are saved."}
            </p>
          </div>
        </div>
      ) : null}
    </form>
  );
}
