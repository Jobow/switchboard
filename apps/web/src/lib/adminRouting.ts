import { parseCues } from "@/lib/routingCues";

export type ProfileDoc = {
  system_prompt?: string;
  temperature?: number;
  max_completion_tokens?: number;
};

export type UnslothDoc = {
  model?: string;
  base_url?: string;
  hf_model?: string;
  load_in_4bit?: boolean;
  max_seq_length?: number;
};

export type RoutingDoc = {
  source?: string;
  local_backend?: string;
  ollama?: { model?: string; base_url?: string };
  cloud?: { model?: string; base_url?: string };
  unsloth?: UnslothDoc;
  policy?: {
    local_first?: boolean;
    cloud_score_threshold?: number;
    max_local_chars?: number;
    history_weight?: number;
    max_completion_tokens?: number;
    cues?: string[];
  };
  timeouts?: {
    ollama_seconds?: number;
    cloud_seconds?: number;
    status_seconds?: number;
    route_deadline_seconds?: number;
    local_ttft_seconds?: number;
  };
  profiles?: Record<string, ProfileDoc>;
  restart_required_fields?: string[];
};

export const SECTIONS = [
  ["strategy", "Strategy"],
  ["models", "Models"],
  ["timeouts", "Timeouts"],
  ["profiles", "Profiles"],
] as const;

export const TIMEOUTS = [
  ["ollama_seconds", "Ollama", "Local generation budget."],
  ["cloud_seconds", "Cloud", "Cloud completion budget."],
  ["local_ttft_seconds", "Local TTFT", "First-token fallback."],
  ["route_deadline_seconds", "Deadline", "Whole-route hard stop."],
  ["status_seconds", "Status check", "Backend health probe."],
] as const;

export function activeSectionId(
  sections: { id: string; top: number }[],
  marker: number,
): string {
  const fallback = sections[0]?.id ?? "strategy";
  const crossed = sections.filter((section) => section.top <= marker);
  if (crossed.length === 0) return fallback;
  const nearest = Math.max(...crossed.map((section) => section.top));
  return crossed.find((section) => nearest - section.top < 2)?.id ?? fallback;
}

export function snapshotOf(doc: RoutingDoc, cuesText: string): string {
  return JSON.stringify({ doc, cues: parseCues(cuesText) });
}

export function restartSnapshot(doc: RoutingDoc): string {
  return JSON.stringify({
    local_backend: doc.local_backend || "ollama",
    hf_model: doc.unsloth?.hf_model || "",
    load_in_4bit: Boolean(doc.unsloth?.load_in_4bit),
    max_seq_length: Number(doc.unsloth?.max_seq_length ?? 0),
  });
}
