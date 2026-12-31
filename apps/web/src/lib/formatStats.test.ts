import { describe, expect, it } from "vitest";
import {
  formatElapsed,
  formatLatency,
  formatTokenUsage,
  formatUsd,
} from "./formatStats";

describe("formatStats", () => {
  it("formats latency in ms and seconds", () => {
    expect(formatLatency(420)).toBe("420 ms");
    expect(formatLatency(1840)).toBe("1.8 s");
    expect(formatLatency(12500)).toBe("13 s");
    expect(formatLatency(undefined)).toBeNull();
  });

  it("formats live elapsed seconds", () => {
    expect(formatElapsed(250)).toBe("0.3 s");
    expect(formatElapsed(10400)).toBe("10 s");
  });

  it("formats token usage clearly", () => {
    expect(
      formatTokenUsage({ prompt_tokens: 56, completion_tokens: 128 }),
    ).toBe("56 in · 128 out · 184 total");
    expect(formatTokenUsage({ completion_tokens: 12 })).toBe("12 out");
    expect(formatTokenUsage({})).toBeNull();
    expect(formatTokenUsage({ prompt_tokens: 0, completion_tokens: 0 })).toBeNull();
  });

  it("formats estimated dollar cost", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.000057)).toBe("$0.000057");
    expect(formatUsd(1.2)).toBe("$1.20");
    expect(formatUsd(undefined)).toBe("—");
  });
});
