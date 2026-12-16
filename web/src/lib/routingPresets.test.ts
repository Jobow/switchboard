import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTING, type RoutingSettings } from "@/lib/api";
import {
  applyRoutingPreset,
  matchRoutingPreset,
  resetRoutingSampling,
  ROUTING_PRESETS,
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
  });

  it("applies creative sampling without changing route", () => {
    const next = applyRoutingPreset(
      { ...base, route: "cloud", profile: "chat" },
      "creative",
    );
    expect(next.route).toBe("cloud");
    expect(next.profile).toBe("chat");
    expect(next.temperature).toBe(0.8);
    expect(next.max_completion_tokens).toBe(2048);
  });

  it("applies balanced preset", () => {
    const next = applyRoutingPreset(base, "balanced");
    expect(next.temperature).toBe(0.4);
    expect(next.max_completion_tokens).toBe(2048);
  });
});

describe("matchRoutingPreset", () => {
  it("returns the matching preset id", () => {
    expect(
      matchRoutingPreset(applyRoutingPreset(base, "precise")),
    ).toBe("precise");
    expect(
      matchRoutingPreset(applyRoutingPreset(base, "creative")),
    ).toBe("creative");
    expect(
      matchRoutingPreset(applyRoutingPreset(base, "balanced")),
    ).toBe("balanced");
  });

  it("returns null when sampling is custom", () => {
    expect(
      matchRoutingPreset({
        ...base,
        temperature: 0.55,
        max_completion_tokens: 1024,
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
      max_completion_tokens: 4096,
    });
    expect(next.route).toBe("ollama");
    expect(next.profile).toBe("concise");
    expect(next.temperature).toBe(DEFAULT_ROUTING.temperature);
    expect(next.max_completion_tokens).toBe(
      DEFAULT_ROUTING.max_completion_tokens,
    );
  });
});
