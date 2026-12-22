import { describe, expect, it } from "vitest";
import {
  SECTIONS,
  activeSectionId,
  restartSnapshot,
  snapshotOf,
} from "./adminRouting";

describe("SECTIONS", () => {
  it("lists the routing jump targets in scan order", () => {
    expect(SECTIONS.map(([id]) => id)).toEqual([
      "strategy",
      "models",
      "timeouts",
      "profiles",
    ]);
  });
});

describe("activeSectionId", () => {
  it("keeps the first section until a later one crosses the marker", () => {
    expect(
      activeSectionId(
        [
          { id: "strategy", top: 120 },
          { id: "models", top: 120 },
          { id: "timeouts", top: 640 },
          { id: "profiles", top: 980 },
        ],
        80,
      ),
    ).toBe("strategy");
  });

  it("selects the last section whose top has reached the marker", () => {
    expect(
      activeSectionId(
        [
          { id: "strategy", top: -200 },
          { id: "models", top: -200 },
          { id: "timeouts", top: 40 },
          { id: "profiles", top: 420 },
        ],
        80,
      ),
    ).toBe("timeouts");
  });

  it("keeps the earlier section when two cards share a row", () => {
    expect(
      activeSectionId(
        [
          { id: "strategy", top: 40 },
          { id: "models", top: 40 },
          { id: "timeouts", top: 520 },
          { id: "profiles", top: 760 },
        ],
        80,
      ),
    ).toBe("strategy");
  });
});

describe("snapshotOf", () => {
  it("treats cue text and parsed cues as the same dirty baseline", () => {
    const doc = { policy: { cues: ["prove", "compare"] } };
    expect(snapshotOf(doc, "prove\ncompare")).toBe(snapshotOf(doc, "prove, compare"));
  });
});

describe("restartSnapshot", () => {
  it("changes when a restart-required Unsloth field changes", () => {
    const base = {
      unsloth: { hf_model: "unsloth/Qwen2.5-3B-Instruct", load_in_4bit: true, max_seq_length: 1024 },
    };
    expect(restartSnapshot(base)).not.toBe(
      restartSnapshot({ ...base, unsloth: { ...base.unsloth, load_in_4bit: false } }),
    );
  });

  it("stays stable when only a hot-reload field changes", () => {
    const base = {
      local_backend: "ollama",
      ollama: { model: "qwen2.5:1.5b-hybrid" },
      unsloth: { model: "qwen2.5:3b", hf_model: "unsloth/Qwen2.5-3B-Instruct" },
    };
    expect(restartSnapshot(base)).toBe(
      restartSnapshot({
        ...base,
        local_backend: "unsloth",
        ollama: { model: "other" },
        unsloth: { ...base.unsloth, model: "other" },
      }),
    );
  });
});
