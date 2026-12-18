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
  };
}

export function clampMaxTokens(value: number): number {
  return Math.min(ADVANCED_MAX_TOKENS, Math.max(32, Math.round(value)));
}
