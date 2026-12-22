import type { ProfileChoice, RoutingSettings } from "@/lib/api";

export type ProfileSampling = {
  temperature?: number;
  max_completion_tokens?: number;
};

export function chatSamplingPayload(
  routing: RoutingSettings,
): Partial<Pick<RoutingSettings, "temperature" | "max_completion_tokens">> {
  if (!routing.sampling_override) return {};
  return {
    temperature: routing.temperature,
    max_completion_tokens: routing.max_completion_tokens,
  };
}

export function applyProfileDefaults(
  routing: RoutingSettings,
  profiles: Partial<Record<ProfileChoice, ProfileSampling>> | undefined,
): RoutingSettings {
  if (routing.sampling_override) {
    return { ...routing, sampling_override: true };
  }
  const live = profiles?.[routing.profile];
  return {
    ...routing,
    sampling_override: false,
    temperature: live?.temperature ?? routing.temperature,
    max_completion_tokens:
      live?.max_completion_tokens ?? routing.max_completion_tokens,
  };
}

export function markSamplingOverride(routing: RoutingSettings): RoutingSettings {
  return { ...routing, sampling_override: true };
}
