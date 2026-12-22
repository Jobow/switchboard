import type { ProfileChoice, RoutingSettings } from "@/lib/api";
import { DEFAULT_ROUTING } from "@/lib/api";

export type RoutingPresetId = "balanced" | "precise" | "creative";

/** Profile-safe token caps aligned with config/switchboard.toml. */
export const PROFILE_TOKEN_CAPS: Record<ProfileChoice, number> = {
  chat: 128,
  code: 256,
  concise: 64,
};

/** Absolute ceiling for the Advanced override slider (VRAM-safe host). */
export const ADVANCED_MAX_TOKENS = 1024;

export const ROUTING_PRESETS: Record<
  RoutingPresetId,
  Pick<RoutingSettings, "temperature" | "max_completion_tokens">
> = {
  balanced: {
    temperature: 0.4,
    max_completion_tokens: PROFILE_TOKEN_CAPS.chat,
  },
  precise: {
    temperature: 0.1,
    max_completion_tokens: PROFILE_TOKEN_CAPS.code,
  },
  creative: {
    temperature: 0.8,
    max_completion_tokens: PROFILE_TOKEN_CAPS.chat,
  },
};

/** Apply a sampling preset while preserving route and profile. */
export function applyRoutingPreset(
  current: RoutingSettings,
  preset: RoutingPresetId,
): RoutingSettings {
  const next = ROUTING_PRESETS[preset];
  return {
    ...current,
    temperature: next.temperature,
    max_completion_tokens: next.max_completion_tokens,
    sampling_override: true,
  };
}

/** Detect which preset matches current sampling settings, if any. */
export function matchRoutingPreset(
  settings: RoutingSettings,
): RoutingPresetId | null {
  const entries = Object.entries(ROUTING_PRESETS) as Array<
    [RoutingPresetId, (typeof ROUTING_PRESETS)[RoutingPresetId]]
  >;
  for (const [id, values] of entries) {
    if (
      settings.temperature === values.temperature &&
      settings.max_completion_tokens === values.max_completion_tokens
    ) {
      return id;
    }
  }
  return null;
}

export function resetRoutingSampling(
  current: RoutingSettings,
): RoutingSettings {
  const cap = PROFILE_TOKEN_CAPS[current.profile] ?? DEFAULT_ROUTING.max_completion_tokens;
  return {
    ...current,
    temperature: DEFAULT_ROUTING.temperature,
    max_completion_tokens: cap,
    sampling_override: false,
  };
}

export function clampMaxTokens(value: number): number {
  return Math.min(ADVANCED_MAX_TOKENS, Math.max(32, Math.round(value)));
}

export type ReplyLengthId = "short" | "medium" | "long";

/** User-facing reply lengths mapped to max_completion_tokens. */
export const REPLY_LENGTHS: Record<ReplyLengthId, number> = {
  short: 128,
  medium: 512,
  long: ADVANCED_MAX_TOKENS,
};

export const REPLY_LENGTH_OPTIONS: {
  id: ReplyLengthId;
  label: string;
  hint: string;
}[] = [
  { id: "short", label: "Short", hint: "Brief answers. Good for quick checks." },
  {
    id: "medium",
    label: "Medium",
    hint: "Room for structured answers and drafts.",
  },
  {
    id: "long",
    label: "Long",
    hint: "Full rewrites and long-form work.",
  },
];

export function tokensForReplyLength(id: ReplyLengthId): number {
  return REPLY_LENGTHS[id];
}

/** Nearest length bucket for a token cap (exact match preferred). */
export function replyLengthFromTokens(tokens: number): ReplyLengthId {
  const value = clampMaxTokens(tokens);
  if (value <= REPLY_LENGTHS.short) return "short";
  if (value <= REPLY_LENGTHS.medium) return "medium";
  return "long";
}

export function replyLengthLabel(tokens: number): string {
  const id = replyLengthFromTokens(tokens);
  return REPLY_LENGTH_OPTIONS.find((item) => item.id === id)?.label || "Short";
}

/** Short → Medium → Long; already Long stays Long. */
export function nextReplyLength(id: ReplyLengthId): ReplyLengthId {
  if (id === "short") return "medium";
  if (id === "medium") return "long";
  return "long";
}

export function applyReplyLength(
  current: RoutingSettings,
  id: ReplyLengthId,
): RoutingSettings {
  return {
    ...current,
    max_completion_tokens: tokensForReplyLength(id),
    sampling_override: true,
  };
}
