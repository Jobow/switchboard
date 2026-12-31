import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/chat/types";
import {
  DOCUMENT_FORMATS,
  DOCUMENT_MAX_TOKENS,
  applyDocumentPrompts,
  buildDocumentFile,
  documentDownloadName,
  documentFormatForIntent,
  documentIntent,
  documentMaxTokens,
  isAnalysisRequest,
  needsDocumentGrounding,
  shouldTreatAsDocumentTurn,
  documentRequestText,
  isSourceRestatement,
  looksIncompleteDocument,
  looksLikeFileRefusal,
  parseDocumentFormat,
  sanitizeDocumentReply,
  wrapDocumentPrompt,
} from "./documents";

describe("wrapDocumentPrompt", () => {
  it("asks for a standalone markdown document and keeps the user request", () => {
    const wrapped = wrapDocumentPrompt("Draft a one-page leave policy");
    expect(wrapped).toContain("standalone Markdown document");
    expect(wrapped).toContain("Draft a one-page leave policy");
    expect(wrapped.toLowerCase()).toContain("only the document");
    expect(wrapped.toLowerCase()).toContain("latest assistant");
    expect(wrapped.toLowerCase()).toContain("analysis");
    expect(wrapped.toLowerCase()).toContain("attached");
    expect(wrapped.toLowerCase()).toContain("placeholder");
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
    expect(DOCUMENT_MAX_TOKENS).toBe(2048);
    expect(documentMaxTokens(128)).toBe(DOCUMENT_MAX_TOKENS);
  });
});

describe("documentIntent", () => {
  it("detects generate/create/export/download file requests", () => {
    expect(documentIntent("Generate a PDF resume")).toBe(true);
    expect(documentIntent("Please create a Word CV")).toBe(true);
    expect(documentIntent("Export this as pdf")).toBe(true);
    expect(documentIntent("Download a docx of the SOP")).toBe(true);
    expect(documentIntent("write a resume for this role")).toBe(true);
    expect(documentIntent("Write a CV")).toBe(true);
  });

  it("leaves ordinary chat prompts alone", () => {
    expect(documentIntent("Hello Switchboard")).toBe(false);
    expect(documentIntent("What is a PDF?")).toBe(false);
    expect(documentIntent("Rewrite a long CV")).toBe(false);
    expect(documentIntent("Summarize the attached role.")).toBe(false);
    expect(documentIntent("analyze my cv")).toBe(false);
  });
});

describe("shouldTreatAsDocumentTurn", () => {
  it("keeps analysis and look-into turns in chat even when Document is on", () => {
    expect(isAnalysisRequest("analyze my cv")).toBe(true);
    expect(isAnalysisRequest("look deeply into this cv")).toBe(true);
    expect(isAnalysisRequest("write a review of this resume")).toBe(true);
    expect(isAnalysisRequest("write up an analysis of my cv")).toBe(true);
    expect(isAnalysisRequest("please refine this cv")).toBe(false);
    expect(shouldTreatAsDocumentTurn("write a review of this resume", true)).toBe(
      false,
    );
    expect(shouldTreatAsDocumentTurn("analyze my cv", true)).toBe(false);
    expect(shouldTreatAsDocumentTurn("look deeply into this cv", true)).toBe(
      false,
    );
    expect(shouldTreatAsDocumentTurn("now generate a pdf for this", false)).toBe(
      true,
    );
    expect(shouldTreatAsDocumentTurn("Draft a leave policy", true)).toBe(true);
    expect(shouldTreatAsDocumentTurn("please refine this cv", true)).toBe(true);
  });
});

describe("needsDocumentGrounding", () => {
  it("covers analysis, summarize, and any attached-document turn", () => {
    expect(needsDocumentGrounding("analyze my cv")).toBe(true);
    expect(needsDocumentGrounding("look deeply into this cv")).toBe(true);
    expect(needsDocumentGrounding("Summarize the attached role.")).toBe(true);
    expect(needsDocumentGrounding("please explain this", true)).toBe(true);
    expect(needsDocumentGrounding("please refine this cv")).toBe(true);
    expect(needsDocumentGrounding("Hello Switchboard")).toBe(false);
  });
});

describe("documentFormatForIntent", () => {
  it("picks PDF when the prompt asks for a PDF", () => {
    expect(documentFormatForIntent("Generate a PDF resume", "md")).toBe("pdf");
  });

  it("keeps the current format when PDF is not requested", () => {
    expect(documentFormatForIntent("Write a resume", "docx")).toBe("docx");
  });
});

describe("sanitizeDocumentReply", () => {
  it("strips markdown fences and trailing chat commentary", () => {
    const cleaned = sanitizeDocumentReply(
      "```markdown\n# Resume\n\nEducation stays.\n```\n\nThis document is a complete standalone resume for the user.",
    );
    expect(cleaned.startsWith("# Resume")).toBe(true);
    expect(cleaned).not.toContain("```");
    expect(cleaned.toLowerCase()).not.toContain("complete standalone resume");
  });

  it("collapses a repeated education section", () => {
    const block =
      "EDUCATION & TRAINING\nMSc Information Technology at University of Example\nBSc Computer Science, Example College\n";
    const cleaned = sanitizeDocumentReply(
      `# Resume\n\n## Experience\nPlatform lead.\n\n${block}\n${block}\n${block}`,
    );
    expect(cleaned.split("University of Example").length - 1).toBe(1);
    expect(cleaned.split("EDUCATION & TRAINING").length - 1).toBe(1);
    expect(cleaned).toContain("Platform lead.");
  });

  it("collapses CRLF education sections", () => {
    const block =
      "EDUCATION & TRAINING\r\nMSc Information Technology at University of Example\r\nBSc Computer Science, Example College\r\n";
    const cleaned = sanitizeDocumentReply(
      `# Resume\r\n\r\n## Experience\r\nPlatform lead.\r\n\r\n${block}\r\n${block}`,
    );
    expect(cleaned.split("University of Example").length - 1).toBe(1);
    expect(cleaned.split("EDUCATION & TRAINING").length - 1).toBe(1);
    expect(cleaned).toContain("Platform lead.");
  });

  it("keeps the first complete CV when a model restarts the resume", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "# Alex Example",
        "",
        "### Professional Experience",
        "Technical Delivery Manager with dated platform roles.",
        "",
        "### EDUCATION & TRAINING",
        "MSc Information Technology Management at University of Example",
        "University of Example [ 01/08/2020 - 09/2022 ]",
        "BSc Computer Science",
        "Example College [ 01/08/2011 - 31/08/2015 ]",
        "",
        "### SKILLS",
        "Power BI, Azure Data Factory, Kubernetes, MariaDB, Python",
        "",
        "---",
        "",
        "# Alex Example Resume",
        "",
        "## Contact Information",
        "- **Name:** Alex Example",
        "- **Email:** example@email.com",
        "",
        "## Summary",
        "Invented second draft.",
        "",
        "---",
        "",
        "# Alex Example Resume (PDF)",
        "This is a PDF version of the resume. To download it:",
        "1. Open this document.",
        '2. Click on "File" in your browser\'s menu bar.',
        "Please note that PDF files may not preserve all formatting from Markdown documents.",
      ].join("\n"),
    );
    expect(cleaned.startsWith("# Alex Example")).toBe(true);
    expect(cleaned).toContain("University of Example");
    expect(cleaned).toContain("Example College");
    expect(cleaned).toContain("Power BI");
    expect(cleaned).not.toContain("Alex Example Resume");
    expect(cleaned).not.toContain("This is a PDF version");
    expect(cleaned).not.toContain("To download it");
    expect(cleaned).not.toContain("Invented second draft");
    expect(cleaned).not.toContain("example@email.com");
  });

  it("keeps H1 analysis sections that are not a restarted resume", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "# CV Analysis",
        "Some intro.",
        "",
        "# Education",
        "MSc at University of Example",
        "",
        "# Skills",
        "Power BI",
        "",
        "# Skills",
        "Power BI again",
      ].join("\n"),
    );
    expect(cleaned).toContain("University of Example");
    expect(cleaned).toContain("Power BI");
    expect(cleaned).toContain("# Education");
    expect(cleaned).toContain("# Skills");
    expect(cleaned).not.toContain("Power BI again");
  });

  it("reads education from a bold colon heading", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "# Resume",
        "",
        "**Education & Training:**",
        "MSc at University of Example",
        "",
        "**Education & Training:**",
        "Repeated University of Example",
      ].join("\n"),
    );
    expect(cleaned).toContain("MSc at University of Example");
    expect(cleaned.split("University of Example").length - 1).toBe(1);
    expect(cleaned).not.toContain("Repeated University of Example");
  });

  it("collapses an all-caps section loop", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "EDUCATION & TRAINING",
        "MSc at University of Example",
        "SKILLS",
        "Power BI, Kubernetes",
        "EDUCATION & TRAINING",
        "MSc at University of Example",
        "SKILLS",
        "Power BI again",
      ].join("\n"),
    );
    expect(cleaned).toContain("University of Example");
    expect(cleaned).toContain("Power BI, Kubernetes");
    expect(cleaned.split("SKILLS").length - 1).toBe(1);
    expect(cleaned).not.toContain("Power BI again");
  });

  it("collapses a looped CV analysis", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "### CV Analysis",
        "",
        "#### Summary",
        "Technical Delivery Manager with dated platform roles.",
        "",
        "**Work Experience**",
        "Platform lead at Example Org.",
        "",
        "**Education & Training:**",
        "MSc Information Technology Management at University of Example",
        "BSc Computer Science, Example College",
        "",
        "#### Skills",
        "Power BI, Kubernetes, MariaDB",
        "",
        "**Language Skills**",
        "English C2",
        "",
        "### Summary",
        "Repeated summary of the same CV.",
        "",
        "**Key Skills:**",
        "Power BI again",
        "",
        "### Contact Information",
        "example@email.com",
      ].join("\n"),
    );
    expect(cleaned).toContain("University of Example");
    expect(cleaned).toContain("Example College");
    expect(cleaned).toContain("Platform lead at Example Org.");
    expect(cleaned).toContain("#### Summary");
    expect(cleaned.split("\n")).not.toContain("### Summary");
    expect(cleaned).not.toContain("Repeated summary of the same CV.");
    expect(cleaned).not.toContain("Power BI again");
    expect(cleaned).not.toContain("example@email.com");
  });

  it("collapses numbered markdown education restarts in analysis replies", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "### Findings",
        "Platform delivery experience.",
        "",
        "### Education & Training:",
        "University of Example",
        "",
        "### Analysis of Attachments",
        "#### 1. Education & Training:",
        "University of Example again.",
      ].join("\n"),
    );
    expect(cleaned.split("University of Example").length - 1).toBe(1);
    expect(cleaned).not.toContain("Analysis of Attachments");
    expect(cleaned).not.toContain("University of Example again.");
  });

  it("collapses a looped non-CV document", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "# Leave Policy",
        "",
        "## Requirements",
        "Submit leave in writing at least five days ahead.",
        "",
        "## Responsibilities",
        "Managers approve or decline within two working days.",
        "",
        "## Requirements",
        "Repeated requirement block.",
        "",
        "## Responsibilities",
        "Repeated responsibility block.",
      ].join("\n"),
    );
    expect(cleaned).toContain("Submit leave in writing");
    expect(cleaned).toContain("Managers approve or decline");
    expect(cleaned.split("## Requirements").length - 1).toBe(1);
    expect(cleaned.split("## Responsibilities").length - 1).toBe(1);
    expect(cleaned).not.toContain("Repeated requirement block.");
    expect(cleaned).not.toContain("Repeated responsibility block.");
  });

  it("collapses education aliases and list-item headings", () => {
    const cleaned = sanitizeDocumentReply(
      [
        "Alex Example has a platform engineering background.",
        "",
        "Education:",
        "- MSc Information Technology Management at University of Example",
        "- BSc Computer Science at Example College",
        "",
        "In summary:",
        "**Skills:**",
        "Power BI, Kubernetes, MariaDB",
        "",
        "**Education & Training:**",
        "- MSc Information Technology Management at University of Example",
        "- BSc Computer Science at Example College",
        "",
        "---",
        "",
        "**To summarize:**",
        "- **Skills:**",
        "    * Power BI",
        "- **Education & Training:**",
        "    - Master's at University of Example",
      ].join("\n"),
    );
    expect(cleaned).toContain("University of Example");
    expect(cleaned).toContain("Example College");
    expect(cleaned).toContain("Power BI, Kubernetes, MariaDB");
    expect(cleaned.split("University of Example").length - 1).toBe(1);
    expect(cleaned).not.toContain("**Education & Training:**");
    expect(cleaned).not.toContain("To summarize");
    expect(cleaned).not.toContain("Master's at University of Example");
  });
});

describe("looksIncompleteDocument", () => {
  it("flags a short placeholder CV draft", () => {
    expect(
      looksIncompleteDocument(
        "**Final CV**\n\n- Contact: [Personal Contact]\n- Email: isabai@example.com\n",
        { document: true, completion_tokens: 66 },
      ),
    ).toBe(true);
  });

  it("does not flag an empty failed reply as an incomplete document", () => {
    expect(
      looksIncompleteDocument("", {
        document: false,
        hasAttachments: true,
        error: "local route is busy; retry shortly",
      }),
    ).toBe(false);
  });

  it("leaves a finished document alone", () => {
    expect(
      looksIncompleteDocument("# Leave Policy\n\n## Request\nSubmit leave in writing.\n", {
        document: true,
        completion_tokens: 534,
      }),
    ).toBe(false);
  });

  it("does not treat a short markdown link as a placeholder", () => {
    expect(
      looksIncompleteDocument(
        "# Notes\n\nSee [handbook](https://example.com/handbook).\n",
        { document: true, completion_tokens: 40 },
      ),
    ).toBe(false);
  });

  it("ignores placeholders on ordinary chat replies", () => {
    expect(
      looksIncompleteDocument("Final CV [Personal Contact]", {
        document: false,
        completion_tokens: 20,
      }),
    ).toBe(false);
  });

  it("flags a looped analysis reply that used attached documents", () => {
    expect(
      looksIncompleteDocument(
        "### CV Analysis\n\n#### Summary\nPlatform lead.\n\n#### Skills\nPower BI\n\n### Summary\nRepeated summary.\n",
        {
          document: false,
          completion_tokens: 400,
          explain: { context: { docs_included: 4 } },
        },
      ),
    ).toBe(true);
  });

  it("flags a looped reply when the thread used attachments but no docs were packed", () => {
    expect(
      looksIncompleteDocument(
        "### CV Analysis\n\n#### Summary\nPlatform lead.\n\n#### Skills\nPower BI\n\n### Summary\nRepeated summary.\n",
        {
          document: false,
          completion_tokens: 400,
          hasAttachments: true,
          explain: { context: { docs_included: 0 } },
        },
      ),
    ).toBe(true);
  });

  it("does not treat H1 analysis sections as a restarted resume", () => {
    expect(
      looksIncompleteDocument(
        "# CV Analysis\nSome intro.\n\n# Education\nUniversity of Example\n\n# Skills\nPower BI\n",
        {
          document: false,
          completion_tokens: 220,
          explain: { context: { docs_included: 1 } },
        },
      ),
    ).toBe(false);
  });

  it("flags list-item education aliases on a document-backed reply", () => {
    expect(
      looksIncompleteDocument(
        "Education:\nUniversity of Example\n\n**Education & Training:**\nExample College\n\n- **Education & Training:**\nRepeated education.\n",
        {
          document: false,
          completion_tokens: 338,
          explain: { context: { docs_included: 1 } },
        },
      ),
    ).toBe(true);
  });

  it("flags a long document that still contains placeholders", () => {
    expect(
      looksIncompleteDocument(
        `# Alex Example\n\n## Experience\n${"Role detail. ".repeat(40)}\nCurrent role at [Company Name].\n`,
        { document: true, completion_tokens: 584 },
      ),
    ).toBe(true);
  });

  it("flags template education lines without requiring brackets", () => {
    expect(
      looksIncompleteDocument(
        "# Resume\n\n## Education\nBachelor of Science\nUniversity Name, Location\n",
        { document: true, completion_tokens: 582 },
      ),
    ).toBe(true);
  });

  it("flags a restarted resume that ends with PDF download commentary", () => {
    expect(
      looksIncompleteDocument(
        "# Alex Example\n\n### EDUCATION & TRAINING\nUniversity of Example\n\n# Alex Example Resume (PDF)\nThis is a PDF version of the resume. To download it:\n",
        { document: true, completion_tokens: 684 },
      ),
    ).toBe(true);
  });

  it("does not treat source CV date brackets as placeholders", () => {
    expect(
      looksIncompleteDocument(
        "# Resume\n\n## Experience\nPlatform lead [01/07/2026 - Current]\n## Education\nMSc [01/08/2020 - 09/2022]\n",
        { document: true, completion_tokens: 540 },
      ),
    ).toBe(false);
  });

  it("does not treat a standalone current-role marker as a placeholder", () => {
    expect(
      looksIncompleteDocument(
        "# Resume\n\n## Experience\nApplication Manager [Current]\n",
        { document: true, completion_tokens: 420 },
      ),
    ).toBe(false);
  });

  it("flags an analysis reply that restates the attached CV", () => {
    const restated =
      "Certainly! Let's analyze your CV:\n\nProfessional Experience:\nExample Org\n\nEducation:\nUniversity of Example\n";
    expect(isSourceRestatement(restated)).toBe(true);
    expect(
      isSourceRestatement(
        "### Findings\nDelivery experience.\n\nProfessional Experience:\nExample Org\n",
      ),
    ).toBe(true);
    expect(
      looksIncompleteDocument(restated, {
        document: false,
        completion_tokens: 913,
        hasAttachments: true,
        userText: "look deeply into this cv",
      }),
    ).toBe(true);
    expect(
      looksIncompleteDocument(restated, {
        document: true,
        completion_tokens: 540,
        userText: "please refine this cv",
      }),
    ).toBe(false);
    expect(
      looksIncompleteDocument(
        "# Alex Example\n\nProfessional Experience:\nExample Org\n\nEducation:\nUniversity of Example\n",
        {
          document: false,
          completion_tokens: 220,
          hasAttachments: true,
          userText: "please review and refine this cv",
        },
      ),
    ).toBe(false);
    expect(
      isSourceRestatement(
        "### Findings\nCertainly! Let's analyze your CV:\n\nProfessional Experience:\nExample Org\n\nEducation:\nUniversity of Example\n",
      ),
    ).toBe(true);
    expect(
      isSourceRestatement(
        "### Findings\nDelivery experience.\n\nProfessional Experience:\nExample Org\n\nEducation:\nUniversity of Example\n\n### Strengths\nClear roles.\n\n### Gaps\nFew metrics.\n",
      ),
    ).toBe(true);
  });
});

describe("looksLikeFileRefusal", () => {
  it("matches local replies that refuse to generate files", () => {
    expect(
      looksLikeFileRefusal(
        "I can't assist with generating PDFs. I can help with text instead.",
      ),
    ).toBe(true);
    expect(looksLikeFileRefusal("I cannot create files on this host.")).toBe(
      true,
    );
  });

  it("ignores ordinary answers", () => {
    expect(looksLikeFileRefusal("Here is a short summary of the role.")).toBe(
      false,
    );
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

  it("re-exports the same draft under another format name", () => {
    const draft = "# Leave Policy\n\nEmployees request leave in writing.";
    expect(buildDocumentFile(draft, "pdf").filename).toBe("leave-policy.pdf");
    expect(buildDocumentFile(draft, "docx").filename).toBe("leave-policy.docx");
    expect(buildDocumentFile(draft, "md").filename).toBe("leave-policy.md");
    expect(buildDocumentFile(draft, "html").filename).toBe("leave-policy.html");
    expect(buildDocumentFile(draft, "txt").filename).toBe("leave-policy.txt");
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
    const latin = buildDocumentFile(
      "# Café résumé\n\nNaïve façade — déjà vu.",
      "pdf",
    );
    const latinText = new TextDecoder("latin1").decode(
      latin.body as Uint8Array,
    );
    expect(latinText).toContain("Café");
    expect(latinText).toContain("résumé");
    expect(latinText).toContain("Naïve");
    expect(latinText).not.toContain("Caf?");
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
