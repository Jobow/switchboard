import type { RouteExplain } from "@/components/chat/types";

const REASON_LABELS: Record<string, string> = {
  length: "length",
  code_fence: "code fence",
  cues: "cues",
  history: "history",
  attachments: "attachments",
  profile: "profile",
  forced: "forced",
  local_first: "local-first",
  cloud_down: "cloud unavailable",
};

export function formatRouteExplain(explain: RouteExplain | undefined): string | null {
  if (!explain) return null;
  const reasons = (explain.reasons || [])
    .map((key) => REASON_LABELS[key] || key)
    .filter(Boolean);
  const scoreBit =
    typeof explain.score === "number" && typeof explain.threshold === "number"
      ? explain.score >= explain.threshold
        ? ` (score ${explain.score} ≥ ${explain.threshold})`
        : ` (score ${explain.score} < ${explain.threshold})`
      : typeof explain.score === "number"
        ? ` (score ${explain.score})`
        : "";
  const skipped = explain.escalation_skipped
    ? ` · skipped ${explain.escalation_skipped}`
    : "";
  if (reasons.length === 0 && !scoreBit && !skipped) {
    return explain.chosen ? `Route: ${explain.chosen}` : null;
  }
  const why = reasons.length > 0 ? reasons.join(" + ") : "policy";
  return `Why: ${explain.chosen || "auto"} — ${why}${scoreBit}${skipped}`;
}

/** Rough completion-token estimate from streamed text (marked est. in UI). */
export function estimateCompletionTokens(text: string): number {
  if (!text) return 0;
  // ~4 chars per token is a common rough heuristic for English/code mix.
  return Math.max(1, Math.round(text.length / 4));
}
