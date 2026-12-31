import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTING, type RoutingSettings } from "@/lib/api";
import {
  applyReplyLength,
  applyRoutingPreset,
  matchRoutingPreset,
  nextReplyLength,
  PROFILE_TOKEN_CAPS,
  replyLengthFromTokens,
  replyLengthLabel,
  REPLY_LENGTHS,
  resetRoutingSampling,
  ROUTING_PRESETS,
  tokensForReplyLength,
} from "@/lib/routingPresets";

const base: RoutingSettings = {
  ...DEFAULT_ROUTING,
  route: "auto",
  profile: "code",
};

describe("applyRoutingPreset", () => {
  it("updates temperature and max tokens for precise", () => {
    const next = applyRoutingPreset(base, "precise");
    expect(next.route).toBe("auto");
    expect(next.profile).toBe("code");
    expect(next.temperature).toBe(ROUTING_PRESETS.precise.temperature);
    expect(next.max_completion_tokens).toBe(
      ROUTING_PRESETS.precise.max_completion_tokens,
    );
    expect(next.max_completion_tokens).toBe(PROFILE_TOKEN_CAPS.code);
  });

  it("applies creative sampling without changing route", () => {
    const next = applyRoutingPreset(
      { ...base, route: "cloud", profile: "chat" },
      "creative",
    );
    expect(next.route).toBe("cloud");
    expect(next.profile).toBe("chat");
    expect(next.temperature).toBe(0.8);
    expect(next.max_completion_tokens).toBe(PROFILE_TOKEN_CAPS.chat);
  });

  it("applies balanced preset with GPU-safe tokens", () => {
    const next = applyRoutingPreset(base, "balanced");
    expect(next.temperature).toBe(0.4);
    expect(next.max_completion_tokens).toBe(PROFILE_TOKEN_CAPS.chat);
  });
});

describe("chat default length", () => {
  it("uses Medium as the chat profile and routing default", () => {
    expect(PROFILE_TOKEN_CAPS.chat).toBe(512);
    expect(DEFAULT_ROUTING.max_completion_tokens).toBe(512);
    expect(PROFILE_TOKEN_CAPS.code).toBe(256);
    expect(PROFILE_TOKEN_CAPS.concise).toBe(64);
  });
});

describe("matchRoutingPreset", () => {
  it("returns the matching preset id", () => {
    expect(matchRoutingPreset(applyRoutingPreset(base, "precise"))).toBe(
      "precise",
    );
    expect(matchRoutingPreset(applyRoutingPreset(base, "creative"))).toBe(
      "creative",
    );
    expect(matchRoutingPreset(applyRoutingPreset(base, "balanced"))).toBe(
      "balanced",
    );
  });

  it("returns null when sampling is custom", () => {
    expect(
      matchRoutingPreset({
        ...base,
        temperature: 0.55,
        max_completion_tokens: 96,
      }),
    ).toBeNull();
  });
});

describe("resetRoutingSampling", () => {
  it("restores default sampling while keeping route and profile", () => {
    const next = resetRoutingSampling({
      route: "ollama",
      profile: "concise",
      temperature: 0.9,
      max_completion_tokens: 512,
    });
    expect(next.route).toBe("ollama");
    expect(next.profile).toBe("concise");
    expect(next.temperature).toBe(DEFAULT_ROUTING.temperature);
    expect(next.max_completion_tokens).toBe(PROFILE_TOKEN_CAPS.concise);
  });
});

describe("reply length", () => {
  it("maps Short Medium Long to token caps", () => {
    expect(tokensForReplyLength("short")).toBe(REPLY_LENGTHS.short);
    expect(tokensForReplyLength("medium")).toBe(REPLY_LENGTHS.medium);
    expect(tokensForReplyLength("long")).toBe(REPLY_LENGTHS.long);
    expect(REPLY_LENGTHS.short).toBe(128);
    expect(REPLY_LENGTHS.medium).toBe(512);
    expect(REPLY_LENGTHS.long).toBe(2048);
  });

  it("picks the nearest length bucket", () => {
    expect(replyLengthFromTokens(64)).toBe("short");
    expect(replyLengthFromTokens(128)).toBe("short");
    expect(replyLengthFromTokens(256)).toBe("medium");
    expect(replyLengthFromTokens(512)).toBe("medium");
    expect(replyLengthFromTokens(800)).toBe("long");
    expect(replyLengthLabel(128)).toBe("Short");
    expect(replyLengthLabel(512)).toBe("Medium");
  });

  it("bumps Short to Medium to Long", () => {
    expect(nextReplyLength("short")).toBe("medium");
    expect(nextReplyLength("medium")).toBe("long");
    expect(nextReplyLength("long")).toBe("long");
  });

  it("applies a length override without changing route", () => {
    const next = applyReplyLength(
      { ...base, route: "ollama", profile: "chat" },
      "medium",
    );
    expect(next.route).toBe("ollama");
    expect(next.max_completion_tokens).toBe(512);
    expect(next.sampling_override).toBe(true);
  });
});
