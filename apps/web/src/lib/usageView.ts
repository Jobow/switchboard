import type { MetricsPayload } from "@/components/chat/types";

const LOCAL_ROUTES = new Set(["ollama", "unsloth", "local"]);

export type UsageView = {
  requests: number;
  errors: number;
  errorRatePct: number;
  localCount: number;
  cloudCount: number;
  otherCount: number;
  localPct: number;
  cloudPct: number;
  otherPct: number;
  totalTokens: number;
  localTokens: number;
  cloudTokens: number;
  autoLocal: number;
  autoCloud: number;
  forcedCloud: number;
  forceCloudRetries: number;
  fallbackError: number;
  fallbackTtft: number;
  fallbacks: number;
  autoScoreUnder: number;
  autoScoreHit: number;
  autoNoSignals: number;
  localBilledUsd: number;
  cloudBilledUsd: number;
  keptLocalUsd: number;
};

function countRoutes(
  byRoute: Record<string, number> | undefined,
  match: (route: string) => boolean,
): number {
  return Object.entries(byRoute || {}).reduce(
    (sum, [route, count]) => (match(route) ? sum + count : sum),
    0,
  );
}

function finiteCount(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function usageView(
  metrics: MetricsPayload | null | undefined,
): UsageView {
  const requests = metrics?.requests ?? 0;
  const derivedLocal = countRoutes(metrics?.by_route, (route) =>
    LOCAL_ROUTES.has(route),
  );
  const derivedCloud = metrics?.by_route?.cloud ?? 0;
  const localCount = finiteCount(metrics?.local, derivedLocal);
  const cloudCount = finiteCount(metrics?.cloud, derivedCloud);
  const otherCount = finiteCount(
    metrics?.other,
    Math.max(0, requests - localCount - cloudCount),
  );
  const fallbackError = metrics?.fallback_error ?? 0;
  const fallbackTtft = metrics?.fallback_ttft ?? 0;
  return {
    requests,
    errors: metrics?.errors ?? 0,
    errorRatePct: Math.round((metrics?.error_rate ?? 0) * 100),
    localCount,
    cloudCount,
    otherCount,
    localPct: Math.round(metrics?.local_pct ?? 0),
    cloudPct: Math.round(metrics?.cloud_pct ?? 0),
    otherPct: requests ? Math.round((otherCount / requests) * 100) : 0,
    totalTokens: (metrics?.prompt_tokens ?? 0) + (metrics?.completion_tokens ?? 0),
    localTokens:
      (metrics?.local_prompt_tokens ?? 0) + (metrics?.local_completion_tokens ?? 0),
    cloudTokens:
      (metrics?.cloud_prompt_tokens ?? 0) + (metrics?.cloud_completion_tokens ?? 0),
    autoLocal: metrics?.auto_local ?? 0,
    autoCloud: metrics?.auto_cloud ?? 0,
    forcedCloud: metrics?.forced_cloud ?? 0,
    forceCloudRetries: metrics?.force_cloud ?? 0,
    fallbackError,
    fallbackTtft,
    fallbacks: fallbackError + fallbackTtft,
    autoScoreUnder: metrics?.auto_score_under ?? 0,
    autoScoreHit: metrics?.auto_score_hit ?? 0,
    autoNoSignals: metrics?.auto_no_signals ?? 0,
    localBilledUsd: metrics?.local_billed_usd ?? 0,
    cloudBilledUsd: metrics?.cloud_billed_usd ?? 0,
    keptLocalUsd: metrics?.kept_local_usd ?? 0,
  };
}
