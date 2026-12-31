import { describe, expect, it } from "vitest";
import {
  overflowHelp,
  ollamaParallelLabel,
  slotCountLabel,
  slotMismatchMessage,
} from "./hostConcurrency";

describe("hostConcurrency", () => {
  it("formats live slot occupancy", () => {
    expect(slotCountLabel(1, 4)).toBe("1 of 4 in use");
    expect(slotCountLabel(0, 4)).toBe("0 of 4 in use");
    expect(slotCountLabel(undefined, 4)).toBe("Unknown");
  });

  it("labels a missing Ollama parallel value", () => {
    expect(ollamaParallelLabel(null)).toBe("Not reported");
    expect(ollamaParallelLabel(4)).toBe("4");
  });

  it("warns when local slots and Ollama parallel differ", () => {
    expect(slotMismatchMessage(4, 4)).toBeNull();
    expect(slotMismatchMessage(2, 4)).toContain("must match Ollama parallel");
    expect(slotMismatchMessage(4, null)).toContain("not reported");
  });

  it("changes overflow help with the switch", () => {
    expect(overflowHelp(true)).toContain("Forced Local also overflows");
    expect(overflowHelp(false)).toContain("wait for a free local slot");
  });
});
