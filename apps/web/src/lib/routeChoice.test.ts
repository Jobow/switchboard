import { describe, expect, it } from "vitest";
import { routeLabel } from "@/lib/api";
import {
  asRoute,
  asRouting,
  localDownMessage,
  localRuntimeUp,
  responseRouteLabel,
  routeDisplayLabel,
  routeHealth,
  selectedLocalDown,
} from "@/lib/routeChoice";
import type { StatusPayload } from "@/components/chat/types";

const status = (overrides: Partial<StatusPayload> = {}): StatusPayload => ({
  auth_enabled: true,
  local_backend: "ollama",
  local_first: false,
  ollama: { up: false, model: "qwen", models: [], detail: "down" },
  unsloth: { up: true, model: "qwen2.5:3b", detail: "" },
  cloud: { up: true, model: "gemini", configured: true, detail: "" },
  ...overrides,
});

describe("asRoute", () => {
  it("keeps explicit local runtimes", () => {
    expect(asRoute("ollama")).toBe("ollama");
    expect(asRoute("unsloth")).toBe("unsloth");
    expect(asRoute("cloud")).toBe("cloud");
  });

  it("falls back to auto for unknown routes", () => {
    expect(asRoute("local")).toBe("auto");
  });
});

describe("asRouting", () => {
  it("keeps stored unsloth settings", () => {
    expect(asRouting({ route: "unsloth", profile: "code" }).route).toBe("unsloth");
  });
});

describe("routeLabel", () => {
  it("marks local runtimes separately from cloud", () => {
    expect(routeLabel("ollama")).toBe("Local · Ollama");
    expect(routeLabel("unsloth")).toBe("Local · Unsloth");
    expect(routeLabel("cloud")).toBe("Cloud");
    expect(routeLabel("auto")).toBe("Auto");
  });
});

describe("routeDisplayLabel", () => {
  it("labels stored route names as local or cloud", () => {
    expect(routeDisplayLabel("ollama")).toBe("Local · Ollama");
    expect(routeDisplayLabel("unsloth")).toBe("Local · Unsloth");
    expect(routeDisplayLabel("local")).toBe("Local · Ollama");
    expect(routeDisplayLabel("cloud")).toBe("Cloud");
    expect(routeDisplayLabel("")).toBe("—");
  });

  it("shows where a reply ran, including fallback", () => {
    expect(responseRouteLabel("ollama", "qwen")).toBe(
      "Local · Ollama (qwen)",
    );
    expect(responseRouteLabel("cloud", "gemini", true, "unsloth")).toBe(
      "Cloud (gemini) · fell back from Local · Unsloth",
    );
  });
});

describe("local health", () => {
  it("treats either local runtime as local up", () => {
    expect(localRuntimeUp(status())).toBe(true);
  });

  it("warns only for the selected local runtime", () => {
    expect(selectedLocalDown(status(), "unsloth")).toBe(false);
    expect(selectedLocalDown(status(), "ollama")).toBe(true);
    expect(selectedLocalDown(status({ local_backend: "unsloth" }), "auto")).toBe(false);
  });

  it("labels route health for local and cloud choices", () => {
    expect(routeHealth(status(), "ollama")).toEqual({
      up: false,
      label: "Offline",
    });
    expect(routeHealth(status(), "unsloth")).toEqual({
      up: true,
      label: "Online",
    });
    expect(routeHealth(status(), "cloud")).toEqual({
      up: true,
      label: "Online",
    });
    expect(routeHealth(status(), "auto")).toEqual({
      up: true,
      label: "Cloud fallback",
    });
    expect(
      routeHealth(
        status({
          local_backend: "unsloth",
          ollama: { up: false, model: "qwen", models: [], detail: "down" },
        }),
        "auto",
      ),
    ).toEqual({ up: true, label: "Unsloth default" });
  });

  it("names the selected local runtime in the down banner", () => {
    expect(localDownMessage(status(), "unsloth")).toContain("Unsloth");
    expect(localDownMessage(status(), "ollama")).toContain("Ollama");
    expect(
      localDownMessage(status({ local_backend: "unsloth", unsloth: { up: false, model: "qwen", detail: "down" } }), "auto"),
    ).toContain("Unsloth");
  });
});
