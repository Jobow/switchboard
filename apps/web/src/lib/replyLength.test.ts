import { describe, expect, it } from "vitest";
import {
  continueReplyPrompt,
  isReplyTruncated,
  joinContinuation,
  longerReplyPlan,
  replyTail,
} from "@/lib/replyLength";

describe("isReplyTruncated", () => {
  it("is true when completion meets the stamped cap", () => {
    expect(
      isReplyTruncated({
        completion_tokens: 128,
        max_completion_tokens: 128,
      }),
    ).toBe(true);
  });

  it("is false while streaming or below the cap", () => {
    expect(
      isReplyTruncated(
        { completion_tokens: 128, max_completion_tokens: 128 },
        true,
      ),
    ).toBe(false);
    expect(
      isReplyTruncated({
        completion_tokens: 64,
        max_completion_tokens: 128,
      }),
    ).toBe(false);
  });

  it("needs both completion and cap", () => {
    expect(isReplyTruncated({ completion_tokens: 128 })).toBe(false);
    expect(isReplyTruncated({ max_completion_tokens: 128 })).toBe(false);
    expect(isReplyTruncated(undefined)).toBe(false);
  });
});

describe("longerReplyPlan", () => {
  it("raises Short and Medium caps before continuing", () => {
    expect(longerReplyPlan(128)).toEqual({ action: "raise", tokens: 512 });
    expect(longerReplyPlan(512)).toEqual({ action: "raise", tokens: 2048 });
    expect(longerReplyPlan(1024)).toEqual({ action: "raise", tokens: 2048 });
  });

  it("continues once the reply is already at the long cap", () => {
    expect(longerReplyPlan(2048)).toEqual({ action: "continue", tokens: 2048 });
    expect(longerReplyPlan(4096)).toEqual({ action: "continue", tokens: 2048 });
  });
});

describe("continue helpers", () => {
  it("keeps the unfinished tail and asks only for the missing continuation", () => {
    const prompt = continueReplyPrompt("Azure DevOps Certified: CI/CD Engineer\n\n**", true);
    expect(prompt).toContain("Azure DevOps Certified: CI/CD Engineer");
    expect(prompt.toLowerCase()).toContain("continuation");
    expect(prompt.toLowerCase()).toContain("document");
  });

  it("joins a continuation onto the truncated prefix", () => {
    expect(joinContinuation("Skills\n\n**", "Certifications**\n- ITIL")).toBe(
      "Skills\n\n**\nCertifications**\n- ITIL",
    );
    expect(joinContinuation("Done.", "Done.\nMore")).toBe("Done.\nMore");
  });

  it("drops a repeated tail window before appending new text", () => {
    const prefix = `${"A".repeat(2000)}\n\nlast section heading`;
    const joined = joinContinuation(
      prefix,
      "last section heading\n\nNew paragraph",
    );
    expect(joined.endsWith("last section heading\nNew paragraph")).toBe(true);
    expect(joined.includes("last section heading\nlast section heading")).toBe(
      false,
    );
  });

  it("keeps the last lines of a long truncated reply", () => {
    const tail = replyTail(`${"a".repeat(2000)}\nlast line`, 20);
    expect(tail.endsWith("last line")).toBe(true);
    expect(tail.length).toBeLessThanOrEqual(20);
  });
});
