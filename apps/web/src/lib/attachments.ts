export const ATTACH_ACCEPT =
  ".txt,.md,.markdown,.json,.csv,.py,.ts,.tsx,.js,.jsx,.css,.html,.toml,.yml,.yaml,.sql,.rs,.go,.java,.xml,.log,.pdf";

export const ATTACH_MAX_BYTES = 512 * 1024;
export const ATTACH_MIN_BYTES = 32 * 1024;
export const ATTACH_MAX_BYTES_CAP = 20 * 1024 * 1024;

export function resolveAttachMaxBytes(
  status?: { uploads?: { max_bytes?: number } } | null,
): number {
  const raw = status?.uploads?.max_bytes;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return ATTACH_MAX_BYTES;
}

export function formatAttachLimit(bytes: number): string {
  const size = Math.max(1, Math.floor(bytes));
  if (size % (1024 * 1024) === 0) return `${size / (1024 * 1024)} MB`;
  if (size % 1024 === 0) return `${size / 1024} KB`;
  return formatByteSize(size);
}

export function attachLimitMessage(bytes: number): string {
  return `Files must be ${formatAttachLimit(bytes)} or smaller.`;
}

const CODE_SUFFIXES = new Set([
  "py",
  "ts",
  "tsx",
  "js",
  "jsx",
  "css",
  "html",
  "json",
  "sql",
  "rs",
  "go",
  "java",
  "xml",
  "toml",
  "yml",
  "yaml",
  "md",
  "markdown",
  "log",
  "csv",
  "txt",
  "pdf",
]);

export function fileExtension(filename: string): string {
  const parts = filename.split(".");
  if (parts.length < 2) return "";
  return parts[parts.length - 1]!.toLowerCase();
}

export function isAllowedAttachmentName(filename: string): boolean {
  const ext = fileExtension(filename);
  return Boolean(ext) && CODE_SUFFIXES.has(ext);
}

export function attachmentIcon(filename: string): string {
  const ext = fileExtension(filename);
  if (ext === "py" || ext === "rs" || ext === "go" || ext === "java") {
    return "code";
  }
  if (ext === "ts" || ext === "tsx" || ext === "js" || ext === "jsx") {
    return "javascript";
  }
  if (ext === "md" || ext === "markdown" || ext === "txt" || ext === "log") {
    return "description";
  }
  if (ext === "json" || ext === "yml" || ext === "yaml" || ext === "toml") {
    return "data_object";
  }
  if (ext === "csv" || ext === "sql") return "table_chart";
  if (ext === "html" || ext === "css" || ext === "xml") return "web";
  if (ext === "pdf") return "picture_as_pdf";
  return "attach_file";
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Guess a fence language for pasted source. */
export function guessPasteLanguage(text: string): string {
  const sample = text.slice(0, 800);
  if (/^\s*import\s+\w+|from\s+\w+\s+import|def\s+\w+\(|async\s+def\s+/m.test(sample)) {
    return "python";
  }
  if (/^\s*(export\s+)?(async\s+)?function\b|^\s*const\s+\w+\s*=|^\s*import\s+.+from\s+['"]/m.test(sample)) {
    return "typescript";
  }
  if (/^\s*package\s+\w+|^\s*func\s+\w+\(/m.test(sample)) return "go";
  if (/^\s*fn\s+\w+|^\s*use\s+\w+::/m.test(sample)) return "rust";
  if (/^\s*SELECT\b|\bFROM\b.+\bWHERE\b/im.test(sample)) return "sql";
  if (/^\s*\{[\s\S]*\}\s*$/.test(sample.trim()) && sample.includes(":")) {
    return "json";
  }
  if (/^#{1,6}\s|^\s*[-*]\s/m.test(sample)) return "markdown";
  return "text";
}

/**
 * If the clipboard looks like a large code paste (and isn't already fenced),
 * wrap it in a markdown fence so chat rendering stays readable.
 */
export function maybeFencePastedCode(text: string): string {
  const trimmed = text.replace(/\r\n/g, "\n");
  if (trimmed.includes("```")) return text;
  const lines = trimmed.split("\n");
  const looksLarge = lines.length >= 8 || trimmed.length >= 400;
  if (!looksLarge) return text;
  const codeSignals =
    /[{};]|^\s*(def|class|function|import|export|const|let|var|fn|package|SELECT)\b/m.test(
      trimmed,
    );
  if (!codeSignals) return text;
  const lang = guessPasteLanguage(trimmed);
  return `\`\`\`${lang}\n${trimmed.replace(/\n$/, "")}\n\`\`\``;
}
