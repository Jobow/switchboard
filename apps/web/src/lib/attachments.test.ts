import { describe, expect, it } from "vitest";
import {
  guessPasteLanguage,
  isAllowedAttachmentName,
  maybeFencePastedCode,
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

describe("guessPasteLanguage", () => {
  it("detects python and sql", () => {
    expect(guessPasteLanguage("def main():\n  return 1\n")).toBe("python");
    expect(guessPasteLanguage("SELECT id FROM users WHERE active = 1")).toBe(
      "sql",
    );
  });
});
