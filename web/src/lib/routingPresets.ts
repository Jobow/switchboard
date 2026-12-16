import type { RoutingSettings } from "@/lib/api";
import { DEFAULT_ROUTING } from "@/lib/api";

export type RoutingPresetId = "balanced" | "precise" | "creative";

export const ROUTING_PRESETS: Record<
  RoutingPresetId,
  Pick<RoutingSettings, "temperature" | "max_completion_tokens">
> = {
  balanced: {
    temperature: 0.4,
    max_completion_tokens: 2048,
  },
  precise: {
    temperature: 0.1,
    max_completion_tokens: 4096,
  },
  creative: {
    temperature: 0.8,
    max_completion_tokens: 2048,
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
  return {
    ...current,
    temperature: DEFAULT_ROUTING.temperature,
    max_completion_tokens: DEFAULT_ROUTING.max_completion_tokens,
  };
}
