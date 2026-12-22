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
    ).toBe("Why: Cloud — code fence + cues (score 8 ≥ 4)");
    expect(
      formatRouteExplain({
        chosen: "ollama",
        score: 1,
        threshold: 4,
        reasons: ["history"],
      }),
    ).toBe("Why: Local · Ollama — history (score 1 < 4)");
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
    ).toContain("skipped Cloud");
  });

  it("omits misleading score for forced routes", () => {
    const label = formatRouteExplain({
      chosen: "cloud",
      score: 0,
      threshold: 4,
      reasons: ["forced"],
      context: { tokens_used: 900, budget: 20000, docs_included: 2 },
    });
    expect(label).toContain("forced");
    expect(label).toContain("docs 2");
    expect(label).not.toContain("score 0");
  });

  it("includes context packing details", () => {
    expect(
      formatRouteExplain({
        chosen: "ollama",
        score: 2,
        threshold: 4,
        reasons: ["attachments"],
        context: {
          tokens_used: 400,
          budget: 1408,
          dropped_turns: 3,
          docs_included: 2,
          summary_included: true,
        },
      }),
    ).toContain("ctx 400/1408");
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
