import { describe, expect, it } from "vitest";
import { joinCues, parseCues } from "./routingCues";

describe("parseCues", () => {
  it("splits lines and commas, dropping blanks", () => {
    expect(parseCues("step by step\nprove, compare\n\nanalyze")).toEqual([
      "step by step",
      "prove",
      "compare",
      "analyze",
    ]);
  });

  it("deduplicates cues case-insensitively and keeps the first spelling", () => {
    expect(parseCues("Prove\nprove\ncompare")).toEqual(["Prove", "compare"]);
  });
});

describe("joinCues", () => {
  it("writes one cue per line", () => {
    expect(joinCues(["prove", "compare"])).toBe("prove\ncompare");
  });
});
