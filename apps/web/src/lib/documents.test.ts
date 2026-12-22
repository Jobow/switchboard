import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/chat/types";
import {
  DOCUMENT_FORMATS,
  DOCUMENT_MAX_TOKENS,
  applyDocumentPrompts,
  buildDocumentFile,
  documentDownloadName,
  documentMaxTokens,
  documentRequestText,
  parseDocumentFormat,
  wrapDocumentPrompt,
} from "./documents";

describe("wrapDocumentPrompt", () => {
  it("asks for a standalone markdown document and keeps the user request", () => {
    const wrapped = wrapDocumentPrompt("Draft a one-page leave policy");
    expect(wrapped).toContain("standalone Markdown document");
    expect(wrapped).toContain("Draft a one-page leave policy");
    expect(wrapped.toLowerCase()).toContain("only the document");
  });

  it("uses the attachment fallback when the request is blank", () => {
    expect(wrapDocumentPrompt("   ")).toContain(
      "Create a document from the attached files.",
    );
  });
});

describe("documentRequestText", () => {
  it("prefers the typed request", () => {
    expect(documentRequestText("Write a README", true)).toBe("Write a README");
  });

  it("falls back to attached files when the box is empty", () => {
    expect(documentRequestText("  ", true)).toBe(
      "Create a document from the attached files.",
    );
  });

  it("stays empty when there is no request or attachment", () => {
    expect(documentRequestText("", false)).toBe("");
  });
});

describe("documentMaxTokens", () => {
  it("uses the document length cap for chat replies", () => {
    expect(documentMaxTokens(128)).toBe(DOCUMENT_MAX_TOKENS);
  });
});

describe("document formats", () => {
  it("offers Word, PDF, Markdown, and other export types", () => {
    expect(DOCUMENT_FORMATS.map((item) => item.id)).toEqual([
      "md",
      "pdf",
      "docx",
      "html",
      "txt",
    ]);
    expect(DOCUMENT_FORMATS.map((item) => item.label)).toEqual([
      "Markdown",
      "PDF",
      "Word",
      "HTML",
      "Text",
    ]);
  });

  it("falls back to markdown for an unknown format", () => {
    expect(parseDocumentFormat("pdf")).toBe("pdf");
    expect(parseDocumentFormat("pages")).toBe("md");
    expect(parseDocumentFormat(undefined)).toBe("md");
  });
});

describe("documentDownloadName", () => {
  it("uses the first markdown heading", () => {
    expect(documentDownloadName("# Leave Policy\n\nBody")).toBe(
      "leave-policy.md",
    );
  });

  it("uses the selected document type extension", () => {
    expect(documentDownloadName("# Leave Policy\n\nBody", "pdf")).toBe(
      "leave-policy.pdf",
    );
    expect(documentDownloadName("# Leave Policy\n\nBody", "docx")).toBe(
      "leave-policy.docx",
    );
  });

  it("falls back when there is no usable title", () => {
    expect(documentDownloadName("   ")).toBe("document.md");
  });
});

describe("buildDocumentFile", () => {
  const markdown = "# Leave Policy\n\nEmployees request leave in writing.";

  it("keeps markdown as the source document", () => {
    const file = buildDocumentFile(markdown, "md");
    expect(file.filename).toBe("leave-policy.md");
    expect(file.mime).toContain("text/markdown");
    expect(file.body).toBe(markdown);
  });

  it("exports HTML with a heading and escaped text", () => {
    const file = buildDocumentFile(
      "# Leave Policy\n\nUse <care> & notice.",
      "html",
    );
    expect(file.filename).toBe("leave-policy.html");
    expect(String(file.body)).toContain("<h1>Leave Policy</h1>");
    expect(String(file.body)).toContain("Use &lt;care&gt; &amp; notice.");
  });

  it("exports plain text without markdown markers", () => {
    const file = buildDocumentFile(
      "# Leave Policy\n\n1. Request leave\n2. Wait for approval",
      "txt",
    );
    expect(file.filename).toBe("leave-policy.txt");
    expect(String(file.body)).toContain("Leave Policy");
    expect(String(file.body)).toContain("1. Request leave");
    expect(String(file.body)).not.toContain("# ");
  });

  it("exports a PDF document", () => {
    const file = buildDocumentFile(
      "# Leave Policy\n\n- Request leave in writing.\n- Use “quotes” and an em dash — here.",
      "pdf",
    );
    expect(file.filename).toBe("leave-policy.pdf");
    expect(file.mime).toBe("application/pdf");
    const bytes = file.body as Uint8Array;
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).toContain("Leave Policy");
    expect(text).toContain("- Request leave in writing.");
    expect(text).toContain('"quotes"');
    const raw = text.slice(text.lastIndexOf("\nxref\n") + 1);
    const table = raw.slice(raw.indexOf("\n") + 1);
    const lines = table.split("\n").filter((line) => /^\d{10} /.test(line));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(`${line}\n`.length).toBe(20);
    }
  });

  it("exports a Word document", () => {
    const file = buildDocumentFile(markdown, "docx");
    expect(file.filename).toBe("leave-policy.docx");
    expect(file.mime).toContain("wordprocessingml");
    const bytes = file.body as Uint8Array;
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});

describe("applyDocumentPrompts", () => {
  const history: ChatMessage[] = [
    {
      id: "u1",
      role: "user",
      content: "Write a short SOP",
      meta: { document: true },
    },
    { id: "a1", role: "assistant", content: "# SOP\n\nSteps" },
    { id: "u2", role: "user", content: "Hello" },
  ];

  it("wraps only user turns marked as documents without mutating history", () => {
    const next = applyDocumentPrompts(history);
    expect(next).not.toBe(history);
    expect(history[0].content).toBe("Write a short SOP");
    expect(next[0].content).toContain("Write a short SOP");
    expect(next[0].content).toContain("standalone Markdown document");
    expect(next[1].content).toBe("# SOP\n\nSteps");
    expect(next[2].content).toBe("Hello");
  });
});
