import type { ChatMessage } from "@/components/chat/types";
import { ADVANCED_MAX_TOKENS } from "@/lib/routingPresets";
import {
  exportDocumentBody,
  type DocumentFile,
  type DocumentFormatId,
} from "@/lib/documentExport";

export type { DocumentFile, DocumentFormatId };

export const DOCUMENT_MAX_TOKENS = ADVANCED_MAX_TOKENS;

export const DOCUMENT_ATTACHMENT_FALLBACK =
  "Create a document from the attached files.";

export const DOCUMENT_FORMATS: {
  id: DocumentFormatId;
  label: string;
  hint: string;
}[] = [
  { id: "md", label: "Markdown", hint: "Editable source document" },
  { id: "pdf", label: "PDF", hint: "Printable PDF file" },
  { id: "docx", label: "Word", hint: "Microsoft Word document" },
  { id: "html", label: "HTML", hint: "Open in a browser" },
  { id: "txt", label: "Text", hint: "Plain text file" },
];

const DOCUMENT_INSTRUCTION = [
  "Write a complete standalone Markdown document.",
  "Start with a title heading, use clear sections, and output only the document.",
  "Do not add chat commentary before or after the document.",
].join(" ");

export function parseDocumentFormat(value: unknown): DocumentFormatId {
  return DOCUMENT_FORMATS.some((item) => item.id === value)
    ? (value as DocumentFormatId)
    : "md";
}

export function documentFormatLabel(format: DocumentFormatId): string {
  return DOCUMENT_FORMATS.find((item) => item.id === format)?.label || "Markdown";
}

export function documentRequestText(
  text: string,
  hasAttachments: boolean,
): string {
  const clean = text.trim();
  if (clean) return clean;
  if (hasAttachments) return DOCUMENT_ATTACHMENT_FALLBACK;
  return "";
}

export function wrapDocumentPrompt(text: string): string {
  const request = text.trim() || DOCUMENT_ATTACHMENT_FALLBACK;
  return `${DOCUMENT_INSTRUCTION}\n\nUser request:\n${request}`;
}

export function documentMaxTokens(_current: number): number {
  return DOCUMENT_MAX_TOKENS;
}

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function documentDownloadName(
  content: string,
  format: DocumentFormatId = "md",
): string {
  const heading = content.match(/^#{1,6}\s+(.+)$/m)?.[1];
  const firstLine = content
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  const slug = slugifyTitle((heading || firstLine || "").replace(/[#*_`]/g, ""));
  return `${slug || "document"}.${format}`;
}

export function buildDocumentFile(
  content: string,
  format: DocumentFormatId = "md",
): DocumentFile {
  const exported = exportDocumentBody(content, format);
  return {
    filename: documentDownloadName(content, format),
    mime: exported.mime,
    body: exported.body,
  };
}

export function applyDocumentPrompts(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => {
    if (message.role !== "user" || !message.meta?.document) return message;
    return { ...message, content: wrapDocumentPrompt(message.content) };
  });
}

export function triggerDocumentDownload(
  content: string,
  format: DocumentFormatId = "md",
): void {
  const file = buildDocumentFile(content, format);
  const payload =
    typeof file.body === "string" ? file.body : new Uint8Array(file.body);
  const blob = new Blob([payload], { type: file.mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 100);
  }
}
