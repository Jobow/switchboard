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
  "If the user refers to an existing draft, rewrite the latest assistant draft in full.",
  "If the latest assistant reply is analysis or findings, rewrite the attached source files instead of that commentary.",
  "Copy education, employers, and dates from the attached source files.",
  "If the draft has placeholders such as University Name or [Graduation Date], replace them with facts from the attached CV.",
  "Do not invent placeholders such as [Name] or [Personal Contact].",
  "Write each section once and do not repeat Education or any other section.",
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

const DOCUMENT_FENCE = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*/i;
const DOCUMENT_TRAILER =
  /\n+(?:This document is a complete[^\n]*|Please let me know[^\n]*|This expanded CV[^\n]*|This is a PDF version[\s\S]*|Please note that PDF[^\n]*)\s*$/i;
const H1_HEADING = /^#[ \t]+\S.*$/gm;
const RESTART_TITLE =
  /^(?:#{1,6}[ \t]+)?[^\n]{0,80}\b(?:resume|cv)\b(?:[ \t]*\([^)]+\))?[ \t]*$/im;
const TRAILING_RULE = /(?:\n[ \t]*---+[ \t]*)+$/;
const DOWNLOAD_COMMENTARY =
  /this is a pdf version|to download it:|please note that pdf/i;
const ANALYSIS_WORDS =
  /\b(analy[sz]e|analysis|review|assess|summari[sz]e|evaluate|examine)\b/i;
const LOOK_INTO = /\blook(?:\s+\w+){0,3}\s+into\b/i;
const REWRITE_WORDS =
  /\b(expand|rewrite|align|tailor|update|detail|refine|improve|polish|revise)\b/i;
const CV_WORDS = /\b(cv|resume|curriculum)\b/i;
const REFERENTIAL = /\b(this|that|these|those|it|them)\b/i;

const LIST_PREFIX = /^(?:[-*+]|\d+\.)[ \t]+/;
const EDU_SECTION_KEYS = new Set([
  "education",
  "education training",
  "education and training",
]);

function canonicalSectionKey(key: string): string {
  return EDU_SECTION_KEYS.has(key) ? "education" : key;
}

function sectionHeadingKey(line: string): string | null {
  const raw = line.trim().replace(LIST_PREFIX, "").trim();
  if (!raw) return null;
  const markdown = raw.match(/^#{1,6}[ \t]+(.+?)\s*$/);
  const bold = raw.match(/^\*\*(.+?)\*\*:?\s*$/);
  const colon = raw.match(/^([A-Za-z][A-Za-z0-9 &/+:-]{1,50}):\s*$/);
  const plain = raw.match(/^[A-Z][A-Z0-9 &/]{3,}$/);
  const text = (markdown?.[1] || bold?.[1] || colon?.[1] || plain?.[0] || "")
    .replace(LIST_PREFIX, "")
    .replace(/[:：]\s*$/, "")
    .trim();
  const key = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return key ? canonicalSectionKey(key) : null;
}

const CV_RESTATE_KEYS = new Set([
  "professional experience",
  "work experience",
  "experience",
  "education",
  "skills",
  "skills languages",
  "languages",
  "professional summary",
  "summary",
  "contact",
  "employment",
  "employment history",
]);
const ANALYZE_PREAMBLE =
  /let'?s analyze|here is an analysis|certainly.{0,40}analy/i;

export function isSourceRestatement(text: string): boolean {
  const body = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const keys: string[] = [];
  for (const line of body.split("\n")) {
    const key = sectionHeadingKey(line);
    if (key) keys.push(key);
  }
  const cvKeys = new Set(
    keys.filter((key) => CV_RESTATE_KEYS.has(key) || key.startsWith("skills")),
  );
  const copyKeys = [...cvKeys].filter(
    (key) =>
      key !== "summary" && key !== "professional summary" && key !== "contact",
  );
  if (copyKeys.length > 0) return true;
  if (cvKeys.size >= 2) return true;
  return ANALYZE_PREAMBLE.test(body) && cvKeys.size > 0;
}

export function hasRepeatedSections(text: string): boolean {
  const seen = new Set<string>();
  for (const line of text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
    const key = sectionHeadingKey(line);
    if (!key) continue;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function collapseRepeatedSections(text: string): string {
  const lines = text.split("\n");
  const seen = new Set<string>();
  let cut = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const key = sectionHeadingKey(lines[index] || "");
    if (!key) continue;
    if (seen.has(key)) {
      cut = index;
      break;
    }
    seen.add(key);
  }
  if (cut < 0) return text;
  const prefix = lines.slice(0, cut).join("\n").trimEnd().replace(TRAILING_RULE, "").trimEnd();
  return prefix || text;
}

function collapseRestartedDocument(text: string): string {
  if (!extractEducationBlock(text)) return text;
  const headings = [...text.matchAll(H1_HEADING)];
  let cut: number | undefined;
  for (const heading of headings.slice(1)) {
    if (heading.index !== undefined && RESTART_TITLE.test(heading[0] || "")) {
      cut = heading.index;
      break;
    }
  }
  if (cut === undefined) {
    const education = EDUCATION_HEADING.exec(text);
    const later = text.slice(education?.index ?? 0).search(RESTART_TITLE);
    if (later >= 0) cut = (education?.index ?? 0) + later;
  }
  if (cut === undefined) return text;
  const prefix = text.slice(0, cut).trimEnd().replace(TRAILING_RULE, "").trimEnd();
  return prefix || text;
}

function collapseRestartedAnalysis(text: string): string {
  const findings = text.search(/^(?:#{1,6}[ \t]+)?(?:\*\*)?findings\b/im);
  if (findings < 0) {
    const first = text.search(ANALYSIS_RESTART);
    if (first < 0) return text;
    const later = text.slice(first + 1).search(ANALYSIS_RESTART);
    if (later < 0) return text;
    return text.slice(0, first + 1 + later).trimEnd() || text;
  }
  const later = text.slice(findings).search(/^(?:#{1,6}[ \t]+)?(?:\*\*)?analysis of attachments\b.*$/im);
  if (later < 0) return text;
  return text.slice(0, findings + later).trimEnd() || text;
}

export function sanitizeDocumentReply(text: string): string {
  let body = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  const fenced = body.match(DOCUMENT_FENCE);
  if (fenced?.[1]) {
    body = fenced[1].trim();
  } else if (body.startsWith("```")) {
    body = body.replace(/^```(?:markdown|md)?\s*\n?/i, "").replace(/\n?```\s*$/, "").trim();
  }
  let previous = "";
  while (body !== previous) {
    previous = body;
    body = collapseRestartedDocument(body);
    body = collapseRestartedAnalysis(body);
    body = body.replace(DOCUMENT_TRAILER, "").trim();
    body = collapseRepeatedEducation(body);
    body = collapseRepeatedSections(body);
  }
  return body;
}

const EDUCATION_HEADING =
  /^[ \t]*(?:[-*+]|\d+\.)?[ \t]*(?:#{1,6}[ \t]*)?(?:\d+\.[ \t]*)?(?:\*\*)?[ \t]*education(?:[ \t]*(?:&|and)[ \t]*training)?[ \t]*:?[ \t]*(?:\*\*)?[ \t]*:?[ \t]*$/im;
const ANALYSIS_RESTART =
  /^(?:#{1,6}[ \t]+)?(?:\*\*)?(?:analysis of attachments|let'?s analyze(?: your)?(?: cv| resume| document)?)\b.*$/im;

function extractEducationBlock(text: string): string {
  const match = EDUCATION_HEADING.exec(text);
  if (!match || match.index === undefined) return "";
  const lines = text.slice(match.index).split(/\r?\n/);
  if (!lines.length) return "";
  const kept = [lines[0]];
  for (const line of lines.slice(1)) {
    if (EDUCATION_HEADING.test(line)) break;
    if (/^#{1,6}\s+/.test(line) && !/education/i.test(line)) break;
    if (/^[A-Z][A-Z0-9 &/]{3,}$/.test(line.trim()) && !/education/i.test(line)) {
      break;
    }
    kept.push(line);
  }
  return kept.join("\n").trim();
}

function collapseRepeatedEducation(text: string): string {
  const first = EDUCATION_HEADING.exec(text);
  if (!first || first.index === undefined) return text;
  const section = extractEducationBlock(text.slice(first.index));
  if (!section) return text;
  const prefix = text.slice(0, first.index).trimEnd();
  let rest = text.slice(first.index + section.length);
  while (true) {
    const later = EDUCATION_HEADING.exec(rest);
    if (!later || later.index === undefined) break;
    const laterSection = extractEducationBlock(rest.slice(later.index));
    if (!laterSection) break;
    rest = rest.slice(0, later.index) + rest.slice(later.index + laterSection.length);
  }
  return [prefix, section, rest.trim()].filter(Boolean).join("\n\n").trim();
}

export function documentMaxTokens(_current: number): number {
  return DOCUMENT_MAX_TOKENS;
}

const FILE_WORDS = /\b(pdfs?|resumes?|cvs?|docx|word)\b/i;
const FILE_ACTIONS = /\b(generate|create|export|download)\b/i;
const WRITE_RESUME = /\bwrite\s+(?:a\s+)?(?:resume|cv)\b/i;
const PDF_WORD = /\bpdfs?\b/i;
const FILE_REFUSAL =
  /can(?:no|['’])t assist with generating pdfs?|cannot create files|can(?:no|['’])t create files|unable to (?:create|generate) (?:pdfs?|files?)/i;

export function documentIntent(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (WRITE_RESUME.test(value)) return true;
  return FILE_ACTIONS.test(value) && FILE_WORDS.test(value);
}

export function isAnalysisRequest(text: string): boolean {
  const value = text.trim();
  if (!value || documentIntent(value)) return false;
  return ANALYSIS_WORDS.test(value) || LOOK_INTO.test(value);
}

export function shouldTreatAsDocumentTurn(
  text: string,
  documentMode: boolean,
): boolean {
  if (isAnalysisRequest(text)) return false;
  return documentMode || documentIntent(text);
}

export function needsDocumentGrounding(
  text: string,
  hasAttachments = false,
): boolean {
  if (hasAttachments) return true;
  const value = text.trim();
  if (!value) return false;
  if (documentIntent(value)) return true;
  if (REWRITE_WORDS.test(value) && (CV_WORDS.test(value) || REFERENTIAL.test(value))) {
    return true;
  }
  return ANALYSIS_WORDS.test(value) || LOOK_INTO.test(value);
}

export function documentFormatForIntent(
  text: string,
  current: DocumentFormatId,
): DocumentFormatId {
  return PDF_WORD.test(text) ? "pdf" : current;
}

export function looksLikeFileRefusal(text: string): boolean {
  return FILE_REFUSAL.test(text.trim());
}

const TEMPLATE_PHRASE =
  /\b(university name|graduation date|company name|your name|insert relevant|personal contact)\b/i;
const BRACKET_TOKEN = /\[([^\]\n]{1,60})\](?!\()/g;

export function hasTemplatePlaceholders(text: string): boolean {
  const body = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\u00a0/g, " ");
  if (TEMPLATE_PHRASE.test(body)) return true;
  for (const match of body.matchAll(BRACKET_TOKEN)) {
    const inner = (match[1] || "").trim();
    if (/^\d/.test(inner) || /^(current|present|now)$/i.test(inner)) continue;
    if (/[A-Za-z]/.test(inner)) return true;
  }
  return false;
}

export function looksIncompleteDocument(
  text: string,
  meta?: {
    document?: boolean;
    completion_tokens?: number;
    explain?: { context?: { docs_included?: number } };
    hasAttachments?: boolean;
    attachments?: { filename?: string }[];
    userText?: string;
    error?: string;
  },
): boolean {
  const grounded =
    Boolean(meta?.document) ||
    (meta?.explain?.context?.docs_included || 0) > 0 ||
    Boolean(meta?.hasAttachments) ||
    (meta?.attachments?.length || 0) > 0;
  if (!grounded) return false;
  const body = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!body) return !meta?.error;
  if (hasTemplatePlaceholders(body) || DOWNLOAD_COMMENTARY.test(body)) return true;
  if (hasRepeatedSections(body)) return true;
  if (
    meta?.userText &&
    isAnalysisRequest(meta.userText) &&
    !(
      REWRITE_WORDS.test(meta.userText) &&
      (CV_WORDS.test(meta.userText) || REFERENTIAL.test(meta.userText))
    ) &&
    isSourceRestatement(body)
  ) {
    return true;
  }
  const headings = [...body.matchAll(H1_HEADING)];
  const restarted = headings
    .slice(1)
    .some((heading) => RESTART_TITLE.test(heading[0] || ""));
  return restarted && Boolean(extractEducationBlock(body));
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
