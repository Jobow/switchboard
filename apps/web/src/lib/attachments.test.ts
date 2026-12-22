import { describe, expect, it } from "vitest";
import {
  ATTACH_MAX_BYTES,
  attachLimitMessage,
  guessPasteLanguage,
  isAllowedAttachmentName,
  maybeFencePastedCode,
  resolveAttachMaxBytes,
} from "./attachments";

describe("isAllowedAttachmentName", () => {
  it("accepts known text suffixes", () => {
    expect(isAllowedAttachmentName("app.tsx")).toBe(true);
    expect(isAllowedAttachmentName("notes.MD")).toBe(true);
    expect(isAllowedAttachmentName("spec.pdf")).toBe(true);
  });

  it("rejects unknown or missing suffixes", () => {
    expect(isAllowedAttachmentName("photo.png")).toBe(false);
    expect(isAllowedAttachmentName("README")).toBe(false);
  });
});

describe("maybeFencePastedCode", () => {
  it("wraps large code-looking pastes", () => {
    const source = Array.from({ length: 12 }, (_, i) => `const x${i} = ${i};`).join(
      "\n",
    );
    const fenced = maybeFencePastedCode(source);
    expect(fenced.startsWith("```")).toBe(true);
    expect(fenced).toContain("typescript");
    expect(fenced.endsWith("```")).toBe(true);
  });

  it("leaves short prose alone", () => {
    const text = "How do I route to local only?";
    expect(maybeFencePastedCode(text)).toBe(text);
  });

  it("does not double-fence already fenced code", () => {
    const text = "```py\nprint(1)\n```";
    expect(maybeFencePastedCode(text)).toBe(text);
  });
});

describe("resolveAttachMaxBytes", () => {
  it("uses the host status limit when present", () => {
    expect(resolveAttachMaxBytes({ uploads: { max_bytes: 2_097_152 } })).toBe(
      2_097_152,
    );
  });

  it("falls back to the default cap", () => {
    expect(resolveAttachMaxBytes(null)).toBe(ATTACH_MAX_BYTES);
    expect(resolveAttachMaxBytes({})).toBe(ATTACH_MAX_BYTES);
  });
});

describe("attachLimitMessage", () => {
  it("names the live kilobyte cap", () => {
    expect(attachLimitMessage(512 * 1024)).toBe(
      "Files must be 512 KB or smaller.",
    );
    expect(attachLimitMessage(2 * 1024 * 1024)).toBe(
      "Files must be 2 MB or smaller.",
    );
  });
});

describe("guessPasteLanguage", () => {
  it("detects python and sql", () => {
    expect(guessPasteLanguage("def main():\n  return 1\n")).toBe("python");
    expect(guessPasteLanguage("SELECT id FROM users WHERE active = 1")).toBe(
      "sql",
    );
  });
});
