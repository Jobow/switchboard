import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/chat/types";
import {
  budgetFillPercent,
  contextTargetLabel,
  latestContextExplain,
  latestUserAttachmentIds,
} from "./contextView";

describe("latestContextExplain", () => {
  it("returns the newest assistant context block", () => {
    const messages: ChatMessage[] = [
      {
        id: "1",
        role: "assistant",
        content: "old",
        meta: { explain: { context: { tokens_used: 10, budget: 100 } } },
      },
      { id: "2", role: "user", content: "hi" },
      {
        id: "3",
        role: "assistant",
        content: "new",
        meta: {
          explain: {
            context: { tokens_used: 40, budget: 200, docs_included: 2 },
          },
        },
      },
    ];
    expect(latestContextExplain(messages)?.tokens_used).toBe(40);
    expect(latestContextExplain(messages)?.docs_included).toBe(2);
  });
});

describe("latestUserAttachmentIds", () => {
  it("reads ids from the last user message", () => {
    const messages: ChatMessage[] = [
      {
        id: "1",
        role: "user",
        content: "first",
        meta: { attachments: [{ id: "a", filename: "a.txt" }] },
      },
      {
        id: "2",
        role: "user",
        content: "second",
        meta: {
          attachments: [
            { id: "b", filename: "b.py" },
            { filename: "no-id.md" },
          ],
        },
      },
    ];
    expect(latestUserAttachmentIds(messages)).toEqual(["b"]);
  });
});

describe("budgetFillPercent", () => {
  it("clamps fill percentage", () => {
    expect(budgetFillPercent({ tokens_used: 50, budget: 100 })).toBe(50);
    expect(budgetFillPercent({ tokens_used: 200, budget: 100 })).toBe(100);
    expect(budgetFillPercent(undefined)).toBeNull();
  });
});

describe("contextTargetLabel", () => {
  it("labels known targets", () => {
    expect(contextTargetLabel("ollama")).toContain("Ollama");
    expect(contextTargetLabel("cloud")).toBe("Cloud");
  });
});
