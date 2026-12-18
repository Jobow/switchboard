import { describe, expect, it } from "vitest";
import { normalizePhase, phaseLabel } from "@/lib/phaseLabel";

describe("phaseLabel", () => {
  it("maps phases to friendly labels", () => {
    expect(phaseLabel("routing", true)).toBe("Routing…");
    expect(phaseLabel("thinking", true)).toBe("Thinking…");
    expect(phaseLabel("thinking", true, 3500)).toBe("Waiting on local… 3s");
    expect(phaseLabel("writing", true)).toBe("Writing…");
    expect(phaseLabel("generating", true)).toBe("Writing…");
    expect(phaseLabel("thinking", false)).toBe("");
  });
});

describe("normalizePhase", () => {
  it("normalizes generating to writing", () => {
    expect(normalizePhase("generating")).toBe("writing");
    expect(normalizePhase("routing")).toBe("routing");
  });
});
