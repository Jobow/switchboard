import { describe, expect, it } from "vitest";
import type { MetricsPayload } from "@/components/chat/types";
import { usageView } from "./usageView";

const hostMetrics: MetricsPayload = {
  requests: 184,
  successes: 178,
  errors: 6,
  error_rate: 0.03260869565217391,
  local_pct: 94.56521739130434,
  cloud_pct: 4.891304347826087,
  latency_p50_ms: 20,
  latency_p95_ms: 1000,
  by_route: { ollama: 174, cloud: 9, auto: 1 },
  prompt_tokens: 57588,
  completion_tokens: 21741,
  local_prompt_tokens: 43868,
  local_completion_tokens: 18215,
  cloud_prompt_tokens: 13720,
  cloud_completion_tokens: 3526,
  auto_local: 21,
  auto_cloud: 0,
  forced_cloud: 3,
  force_cloud: 1,
  fallback_error: 2,
  fallback_ttft: 1,
  auto_score_under: 21,
  auto_score_hit: 0,
  auto_no_signals: 21,
  local_billed_usd: 0,
  cloud_billed_usd: 0.012931,
  kept_local_usd: 0.0586979,
  local: 174,
  cloud: 9,
  other: 1,
};

describe("usageView", () => {
  it("keeps request, route, token, decision, and cost numbers aligned", () => {
    const view = usageView(hostMetrics);
    expect(view.requests).toBe(184);
    expect(view.errors).toBe(6);
    expect(view.errorRatePct).toBe(3);
    expect(view.localCount).toBe(174);
    expect(view.cloudCount).toBe(9);
    expect(view.otherCount).toBe(1);
    expect(view.localCount + view.cloudCount + view.otherCount).toBe(view.requests);
    expect(view.localPct).toBe(95);
    expect(view.cloudPct).toBe(5);
    expect(view.otherPct).toBe(1);
    expect(view.totalTokens).toBe(79329);
    expect(view.localTokens).toBe(62083);
    expect(view.cloudTokens).toBe(17246);
    expect(view.autoLocal).toBe(21);
    expect(view.autoCloud).toBe(0);
    expect(view.forcedCloud).toBe(3);
    expect(view.forceCloudRetries).toBe(1);
    expect(view.fallbacks).toBe(3);
    expect(view.localBilledUsd).toBe(0);
    expect(view.cloudBilledUsd).toBe(0.012931);
    expect(view.keptLocalUsd).toBe(0.0586979);
  });

  it("derives local and cloud counts from by_route when totals are absent", () => {
    const view = usageView({
      ...hostMetrics,
      local: undefined,
      cloud: undefined,
      other: undefined,
      by_route: { ollama: 2, unsloth: 1, cloud: 1 },
      requests: 4,
      local_pct: 75,
      cloud_pct: 25,
    });
    expect(view.localCount).toBe(3);
    expect(view.cloudCount).toBe(1);
    expect(view.otherCount).toBe(0);
  });
});
