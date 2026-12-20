"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { UnslothDoc } from "@/lib/adminRouting";

export default function RoutingUnslothFields({
  unsloth,
  onChange,
}: {
  unsloth?: UnslothDoc;
  onChange: (next: UnslothDoc) => void;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-dark dark:text-white">Unsloth</p>
        {unsloth?.base_url ? (
          <p className="font-mono text-xs text-darklink">{unsloth.base_url}</p>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="unsloth-model">Unsloth model</Label>
          <Input
            id="unsloth-model"
            className="mt-1.5 font-mono text-sm"
            value={unsloth?.model || ""}
            onChange={(e) => onChange({ ...unsloth, model: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="unsloth-hf">Hugging Face model</Label>
          <Input
            id="unsloth-hf"
            className="mt-1.5 font-mono text-sm"
            value={unsloth?.hf_model || ""}
            onChange={(e) => onChange({ ...unsloth, hf_model: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="unsloth-seq">Max sequence length</Label>
          <Input
            id="unsloth-seq"
            className="mt-1.5"
            type="number"
            min={1}
            value={unsloth?.max_seq_length ?? 1024}
            onChange={(e) =>
              onChange({ ...unsloth, max_seq_length: Number(e.target.value) })
            }
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3 py-2">
          <div>
            <Label htmlFor="unsloth-4bit">Load in 4-bit</Label>
            <p className="text-xs text-darklink">Restart required</p>
          </div>
          <Switch
            id="unsloth-4bit"
            checked={Boolean(unsloth?.load_in_4bit)}
            onCheckedChange={(checked) => onChange({ ...unsloth, load_in_4bit: checked })}
          />
        </div>
      </div>
    </div>
  );
}
