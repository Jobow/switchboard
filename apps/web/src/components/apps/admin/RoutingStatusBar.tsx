"use client";

import { Badge } from "@/components/ui/badge";

type StatusLike = {
  ollama?: { up?: boolean };
  cloud?: { up?: boolean; configured?: boolean };
} | null;

export default function RoutingStatusBar({
  localName,
  localFirst,
  localModel,
  cloudModel,
  status,
}: {
  localName: string;
  localFirst: boolean;
  localModel: string;
  cloudModel: string;
  status: StatusLike;
}) {
  const cloudBadge = !status?.cloud?.configured
    ? { label: "Not set", variant: "lightWarning" as const }
    : status.cloud.up
      ? { label: "Up", variant: "lightSuccess" as const }
      : { label: "Down", variant: "lightError" as const };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-background px-3 py-2">
      <Badge variant="lightSecondary">{localName}</Badge>
      <Badge variant={localFirst ? "lightSuccess" : "lightSecondary"}>
        Local first {localFirst ? "on" : "off"}
      </Badge>
      <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
      <span className="truncate font-mono text-xs text-dark dark:text-white">{localModel}</span>
      <Badge variant={status?.ollama?.up ? "lightSuccess" : "lightWarning"}>
        {status?.ollama?.up ? "Up" : "Down"}
      </Badge>
      <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
      <span className="truncate font-mono text-xs text-dark dark:text-white">{cloudModel}</span>
      <Badge variant={cloudBadge.variant}>{cloudBadge.label}</Badge>
    </div>
  );
}
