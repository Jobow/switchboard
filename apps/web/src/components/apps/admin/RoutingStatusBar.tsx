"use client";

import { Badge } from "@/components/ui/badge";

type StatusLike = {
  ollama?: { up?: boolean };
  unsloth?: { up?: boolean };
  cloud?: { up?: boolean; configured?: boolean };
} | null;

function runtimeBadge(up: boolean | undefined) {
  return up
    ? { label: "Up", variant: "lightSuccess" as const }
    : { label: "Down", variant: "lightWarning" as const };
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
  const cloudBadge = !status?.cloud?.configured
    ? { label: "Not set", variant: "lightWarning" as const }
    : status.cloud.up
      ? { label: "Up", variant: "lightSuccess" as const }
      : { label: "Down", variant: "lightError" as const };
  const ollamaBadge = runtimeBadge(status?.ollama?.up);
  const unslothBadge = runtimeBadge(status?.unsloth?.up);

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-background px-3 py-2">
      <Badge variant="lightSecondary">Auto default · {localName}</Badge>
      <Badge variant={localFirst ? "lightSuccess" : "lightSecondary"}>
        Local first {localFirst ? "on" : "off"}
      </Badge>
      <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
      <span className="truncate font-mono text-xs text-dark dark:text-white">
        Ollama · {localModel}
      </span>
      <Badge variant={ollamaBadge.variant}>{ollamaBadge.label}</Badge>
      <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
      <span className="truncate font-mono text-xs text-dark dark:text-white">
        Unsloth · {unslothModel || "—"}
      </span>
      <Badge variant={unslothBadge.variant}>{unslothBadge.label}</Badge>
      <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
      <span className="truncate font-mono text-xs text-dark dark:text-white">
        Cloud · {cloudModel}
      </span>
      <Badge variant={cloudBadge.variant}>{cloudBadge.label}</Badge>
    </div>
  );
}
