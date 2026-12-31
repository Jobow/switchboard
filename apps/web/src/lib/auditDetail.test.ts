import { describe, expect, it } from "vitest";
import { auditDetailFields } from "./auditDetail";

describe("auditDetailFields", () => {
  it("keeps secondary audit fields for the row sheet", () => {
    expect(
      auditDetailFields({
        model: "qwen2.5:3b",
        fallback: true,
        fallback_reason: "ttft_timeout",
        force_cloud: true,
        error: "timeout",
        prompt: "hello",
      }),
    ).toEqual([
      { label: "Model", value: "qwen2.5:3b" },
      { label: "Fallback", value: "slow start" },
      { label: "Force cloud", value: "yes" },
      { label: "Error", value: "timeout" },
      { label: "Prompt", value: "hello" },
    ]);
  });

  it("hides empty secondary fields and unlabeled fallbacks", () => {
    expect(auditDetailFields({ fallback: true })).toEqual([
      { label: "Fallback", value: "error" },
    ]);
    expect(auditDetailFields({})).toEqual([]);
  });

  it("labels a busy local overflow separately from a local error", () => {
    expect(
      auditDetailFields({ fallback: true, fallback_reason: "local_busy" }),
    ).toEqual([{ label: "Fallback", value: "local busy" }]);
  });
});
