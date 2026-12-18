import { describe, expect, it } from "vitest";
import {
  estimateCompletionTokens,
  formatRouteExplain,
} from "@/lib/routeExplain";

describe("formatRouteExplain", () => {
  it("formats score and reasons", () => {
    expect(
      formatRouteExplain({
        chosen: "cloud",
        score: 8,
        threshold: 4,
        reasons: ["code_fence", "cues"],
      }),
    ).toBe("Why: cloud — code fence + cues (score 8 ≥ 4)");
    expect(
      formatRouteExplain({
        chosen: "ollama",
        score: 1,
        threshold: 4,
        reasons: ["history"],
      }),
    ).toBe("Why: ollama — history (score 1 < 4)");
  });

  it("includes escalation skipped", () => {
    expect(
      formatRouteExplain({
        chosen: "ollama",
        score: 6,
        threshold: 4,
        reasons: ["length"],
        escalation_skipped: "cloud",
      }),
    ).toContain("skipped cloud");
  });

  it("returns null when empty", () => {
    expect(formatRouteExplain(undefined)).toBeNull();
    expect(formatRouteExplain({})).toBeNull();
  });
});

describe("estimateCompletionTokens", () => {
  it("estimates from character length", () => {
    expect(estimateCompletionTokens("abcd")).toBe(1);
    expect(estimateCompletionTokens("a".repeat(40))).toBe(10);
  });
});
