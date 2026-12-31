"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import AdminPageHeader from "../layout/AdminPageHeader";
import CardBox from "@/components/shared/CardBox";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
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
  const [savedRestart, setSavedRestart] = useState("");
  const [restartNote, setRestartNote] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState("chat");
  const [resetOpen, setResetOpen] = useState(false);
  const canMutate = isAdminRole(user?.role);
  const locked = busy || !canMutate;

  const applyDoc = useCallback((data: RoutingDoc) => {
    const cues = joinCues(data.policy?.cues || []);
    setDoc(data);
    setCuesText(cues);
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
      applyDoc(nextDoc);
      if (restartChanged) {
        const note = "Restart the Unsloth process to apply load settings.";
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
      <div className="flex flex-col gap-4">
        <AdminPageHeader
          title="Routing"
          subtitle="Configure auto-routing thresholds, local and cloud models, timeouts, and chat profiles."
        />
        <CardBox>
          {loadError ? (
            <Alert variant="lighterror">
              <AlertDescription>{loadError}</AlertDescription>
            </Alert>
          ) : (
            <div className="flex items-center gap-2 py-4 text-sm text-darklink">
              <Icon icon="solar:refresh-linear" height={18} className="animate-spin" />
              Loading routing policy…
            </div>
          )}
        </CardBox>
      </div>
    );
  }

  const policy = doc.policy || {};
  const timeouts = doc.timeouts || {};
  const profiles = doc.profiles || {};
  const localName = doc.local_backend === "unsloth" ? "Unsloth" : "Ollama";
  const localModel = doc.ollama?.model || "—";
  const unslothModel = doc.unsloth?.model || "—";

  return (
    <form onSubmit={onSave} className="flex flex-col gap-4">
      <AdminPageHeader
        title="Routing"
        subtitle="Decide when prompts stay on the local GPU and when they escalate to cloud."
        actions={
          <>
            <Badge variant="lightInfo">Source · {doc.source || "toml"}</Badge>
            {dirty ? <Badge variant="lightWarning">Unsaved changes</Badge> : null}
            {canMutate ? (
              <>
                <Button type="submit" size="sm" className="rounded-xl" disabled={busy || !dirty}>
                  {busy ? "Saving…" : dirty ? "Save routing" : "Saved"}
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
            Operators can view routing. Only admins can save or reset it.
          </AlertDescription>
        </Alert>
      ) : null}

      <RoutingStatusBar
        localName={localName}
        localFirst={Boolean(policy.local_first)}
        localModel={localModel}
        unslothModel={unslothModel}
        cloudModel={doc.cloud?.model || "—"}
        status={status}
      />

      {restartDirty || restartNote ? (
        <Alert variant="lightwarning">
          <AlertDescription>
            {restartNote ||
              "Unsloth load settings changed. Restart the Unsloth process after saving."}
          </AlertDescription>
        </Alert>
      ) : null}

      <RoutingSectionNav />

      <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <div id="strategy" className="min-w-0 scroll-mt-40">
            <CardBox className="min-w-0 flex flex-col gap-3">
              <div>
                <h2 className="card-title">Strategy</h2>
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
              <Accordion type="single" collapsible defaultValue="cues">
                <AccordionItem value="cues">
                  <AccordionTrigger>Escalation cues ({cues.length})</AccordionTrigger>
                  <AccordionContent>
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
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </CardBox>
          </div>

          <div id="models" className="min-w-0 scroll-mt-40">
            <CardBox className="min-w-0 flex flex-col gap-3">
              <div>
                <h2 className="card-title">Models</h2>
                <p className="mt-1 text-sm text-darklink">
                  Local stays on this host. Cloud leaves this host. Auto uses the default local runtime.
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                  Local
                </p>
                <p className="mt-1 mb-3 text-sm text-darklink">
                  Ollama and Unsloth run on this host.
                </p>
                <Label htmlFor="local-backend">Auto default local</Label>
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
                <FieldHint>Auto uses this runtime on the next request.</FieldHint>
              </div>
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
              <Accordion type="single" collapsible>
                <AccordionItem value="unsloth">
                  <AccordionTrigger>Unsloth load settings</AccordionTrigger>
                  <AccordionContent>
                    <RoutingUnslothFields
                      unsloth={doc.unsloth}
                      onChange={(unsloth) => setDoc({ ...doc, unsloth })}
                    />
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
              <div className="pt-2 border-t border-border/70">
                <p className="text-xs font-medium uppercase tracking-wide text-darklink">
                  Cloud
                </p>
                <p className="mt-1 mb-3 text-sm text-darklink">
                  Prompts leave this host when Auto escalates or chat forces Cloud.
                </p>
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
            </CardBox>
          </div>

        </div>

        <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div id="timeouts" className="min-w-0 scroll-mt-40">
          <CardBox className="flex flex-col gap-3">
            <div>
              <h2 className="card-title">Timeouts</h2>
              <p className="mt-1 text-sm text-darklink">All values are in seconds.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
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

          <RoutingProfiles
            profiles={profiles}
            profileTab={profileTab}
            defaultMaxTokens={policy.max_completion_tokens ?? 512}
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
        <p className="text-xs text-darklink">
          {dirty ? "Unsaved routing changes stay in this form until you save." : "All routing changes are saved."}
        </p>
      ) : null}
      <ConfirmDialog
        open={resetOpen}
        kind="routing-reset"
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
