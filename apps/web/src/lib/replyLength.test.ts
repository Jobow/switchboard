import { describe, expect, it } from "vitest";
import { isReplyTruncated } from "@/lib/replyLength";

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
