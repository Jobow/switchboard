import type { StreamPhase } from "@/components/chat/types";

export function phaseLabel(
  phase: StreamPhase | undefined,
  streaming: boolean,
  waitMs?: number,
  route?: string,
): string {
  if (!streaming) return "";
  if (phase === "routing") return "Routing…";
  if (phase === "queued") {
    const side = route === "cloud" ? "cloud" : "local";
    if (typeof waitMs === "number" && waitMs >= 1000) {
      return `Waiting for ${side} slot… ${Math.floor(waitMs / 1000)}s`;
    }
    return `Waiting for ${side} slot…`;
  }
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
  if (phase === "routing" || phase === "thinking" || phase === "queued") {
    return phase;
  }
  if (phase === "generating" || phase === "writing") return "writing";
  return undefined;
}
