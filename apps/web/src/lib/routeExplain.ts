import type { RouteExplain } from "@/components/chat/types";
import { routeDisplayLabel } from "@/lib/routeChoice";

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

function fallbackRoute(explain: RouteExplain): string {
  const from = explain.failed_side
    ? `fell back from ${routeDisplayLabel(explain.failed_side)}`
    : "fell back";
  const reason =
    explain.fallback_reason === "ttft_timeout"
      ? "first token timeout"
      : explain.fallback_reason === "analysis_restatement"
        ? "restated the file"
        : explain.fallback_reason === "local_busy"
          ? "local slots busy"
          : "local error";
  return `${from} · ${reason}`;
}

export function formatRouteExplain(explain: RouteExplain | undefined): string | null {
  if (!explain) return null;
  const reasons = (explain.reasons || [])
    .map((key) => REASON_LABELS[key] || key)
    .filter(Boolean);
  const forced = (explain.reasons || []).includes("forced");
  const fallback = Boolean(explain.fallback);
  // Forced routes always report score 0 — don't imply a failed auto policy.
  const scoreBit =
    forced || fallback
      ? ""
      : typeof explain.score === "number" && typeof explain.threshold === "number"
        ? explain.score >= explain.threshold
          ? ` (score ${explain.score} ≥ ${explain.threshold})`
          : ` (score ${explain.score} < ${explain.threshold})`
        : typeof explain.score === "number"
          ? ` (score ${explain.score})`
          : "";
  const skipped = explain.escalation_skipped
    ? ` · skipped ${routeDisplayLabel(explain.escalation_skipped)}`
    : "";
  const ctx = explain.context;
  const contextBit = ctx
    ? [
        typeof ctx.tokens_used === "number" && typeof ctx.budget === "number"
          ? `ctx ${ctx.tokens_used}/${ctx.budget}`
          : null,
        typeof ctx.dropped_turns === "number" && ctx.dropped_turns > 0
          ? `dropped ${ctx.dropped_turns}`
          : null,
        typeof ctx.docs_included === "number" && ctx.docs_included > 0
          ? `docs ${ctx.docs_included}`
          : null,
        typeof ctx.docs_included === "number" &&
        ctx.docs_included === 0 &&
        Array.isArray(ctx.attachment_ids) &&
        ctx.attachment_ids.length > 0
          ? "docs 0"
          : null,
        ctx.summary_included ? "summary" : null,
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  const contextSuffix = contextBit ? ` · ${contextBit}` : "";
  if (
    reasons.length === 0 &&
    !scoreBit &&
    !skipped &&
    !contextBit &&
    !fallback
  ) {
    return explain.chosen ? `Route: ${routeDisplayLabel(explain.chosen)}` : null;
  }
  const detail = fallback
    ? fallbackRoute(explain)
    : reasons.length > 0
      ? reasons.join(" + ")
      : "no score signals";
  return `Route: ${routeDisplayLabel(explain.chosen || "auto")} — ${detail}${scoreBit}${skipped}${contextSuffix}`;
}

/** Rough completion-token estimate from streamed text (marked est. in UI). */
export function estimateCompletionTokens(text: string): number {
  if (!text) return 0;
  // ~4 chars per token is a common rough heuristic for English/code mix.
  return Math.max(1, Math.round(text.length / 4));
}
