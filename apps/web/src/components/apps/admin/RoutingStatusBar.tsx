"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type StatusLike = {
  ollama?: { up?: boolean };
  unsloth?: { up?: boolean };
  cloud?: { up?: boolean; configured?: boolean };
} | null;

function RuntimeCard({
  label,
  value,
  status,
  tone,
}: {
  label: string;
  value: string;
  status: string;
  tone: "ok" | "warn";
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface/90 dark:bg-dark-surface/70 px-3.5 py-3">
      <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {label}
      </p>
      <Tooltip>
        <TooltipTrigger asChild>
          <p className="mt-1 font-code text-code-sm truncate text-light-on-surface dark:text-dark-on-surface">
            {value}
          </p>
        </TooltipTrigger>
        <TooltipContent>{value}</TooltipContent>
      </Tooltip>
      <p className={`mt-1 font-label text-label-sm ${tone === "ok" ? "text-success" : "text-warning"}`}>
        {status}
      </p>
    </div>
  );
}

export default function RoutingStatusBar({
  localName,
  localFirst,
  localModel,
  unslothModel,
  cloudModel,
  status,
}: {
  localName: string;
  localFirst: boolean;
  localModel: string;
  unslothModel?: string;
  cloudModel: string;
  status: StatusLike;
}) {
  const cloudStatus = !status?.cloud?.configured
    ? "Not set"
    : status.cloud.up
      ? "Up"
      : "Down";

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <RuntimeCard
        label="Auto default"
        value={`${localName} · ${localName === "Unsloth" ? unslothModel || "—" : localModel}`}
        status={`Local first ${localFirst ? "on" : "off"}`}
        tone={localFirst ? "ok" : "warn"}
      />
      <RuntimeCard
        label="Local runtimes"
        value={`Ollama ${localModel} · Unsloth ${unslothModel || "—"}`}
        status={`Ollama ${status?.ollama?.up ? "up" : "down"} · Unsloth ${status?.unsloth?.up ? "up" : "down"}`}
        tone={status?.ollama?.up || status?.unsloth?.up ? "ok" : "warn"}
      />
      <RuntimeCard
        label="Cloud"
        value={cloudModel}
        status={cloudStatus}
        tone={cloudStatus === "Up" ? "ok" : "warn"}
      />
    </div>
  );
}
