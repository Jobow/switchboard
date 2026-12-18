import type { StreamPhase } from "@/components/chat/types";

export function phaseLabel(
  phase: StreamPhase | undefined,
  streaming: boolean,
  waitMs?: number,
): string {
  if (!streaming) return "";
  if (phase === "routing") return "Routing…";
  if (phase === "thinking") {
    if (typeof waitMs === "number" && waitMs >= 1000) {
      return `Waiting on local… ${Math.floor(waitMs / 1000)}s`;
    }
    return "Thinking…";
  }
  if (phase === "generating" || phase === "writing") return "Writing…";
  return "Working…";
}

export function normalizePhase(
  phase: string | undefined,
): StreamPhase | undefined {
  if (phase === "routing" || phase === "thinking") return phase;
  if (phase === "generating" || phase === "writing") return "writing";
  return undefined;
}
