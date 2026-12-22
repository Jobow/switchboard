import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTING, type RoutingSettings } from "@/lib/api";
import {
  applyProfileDefaults,
  chatSamplingPayload,
  markSamplingOverride,
} from "@/lib/sampling";

const profiles = {
  chat: { temperature: 0.4, max_completion_tokens: 128 },
  code: { temperature: 0.2, max_completion_tokens: 256 },
};

const base: RoutingSettings = {
  ...DEFAULT_ROUTING,
  profile: "chat",
};

describe("chatSamplingPayload", () => {
  it("omits sampling when the user has not overridden profile defaults", () => {
    expect(chatSamplingPayload(base)).toEqual({});
  });

  it("sends custom sampling when the user overrides", () => {
    expect(
      chatSamplingPayload({
        ...base,
        sampling_override: true,
        temperature: 0.9,
        max_completion_tokens: 64,
      }),
    ).toEqual({ temperature: 0.9, max_completion_tokens: 64 });
  });
});

describe("applyProfileDefaults", () => {
  it("applies live profile caps when switching profile without an override", () => {
    const next = applyProfileDefaults({ ...base, profile: "code" }, profiles);
    expect(next.temperature).toBe(0.2);
    expect(next.max_completion_tokens).toBe(256);
    expect(next.sampling_override).toBe(false);
  });

  it("keeps a custom override when switching profile", () => {
    const next = applyProfileDefaults(
      {
        ...base,
        profile: "code",
        sampling_override: true,
        temperature: 0.9,
        max_completion_tokens: 64,
      },
      profiles,
    );
    expect(next.temperature).toBe(0.9);
    expect(next.max_completion_tokens).toBe(64);
  });
});

describe("markSamplingOverride", () => {
  it("flags custom temperature or token edits", () => {
    const next = markSamplingOverride({ ...base, temperature: 0.7 });
    expect(next.sampling_override).toBe(true);
  });
});
