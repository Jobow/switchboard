export type DocumentFormatId = "md" | "pdf" | "docx" | "html" | "txt";

export type DocumentFile = {
  filename: string;
  mime: string;
  body: string | Uint8Array;
};

const FORMAT_MIME: Record<DocumentFormatId, string> = {
  md: "text/markdown;charset=utf-8",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html;charset=utf-8",
  txt: "text/plain;charset=utf-8",
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineHtml(value: string): string {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/^#{1,6}\s+/, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/, "- ")
    .replace(/^\s*(\d+\.)\s+/, "$1 ");
}

export function markdownToPlainText(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => stripInlineMarkdown(line).trimEnd())
    .join("\n")
    .trim();
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let list: string[] = [];
  let listTag: "ul" | "ol" = "ul";
  let fence: string[] | null = null;

  const flushList = () => {
    if (list.length === 0) return;
    blocks.push(
      `<${listTag}>${list.map((item) => `<li>${item}</li>`).join("")}</${listTag}>`,
    );
    list = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      flushList();
      if (fence) {
        blocks.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
        fence = null;
      } else {
        fence = [];
      }
      continue;
    }
    if (fence) {
      fence.push(line);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushList();
      const level = heading[1].length;
      blocks.push(`<h${level}>${inlineHtml(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    if (bullet) {
      if (list.length > 0 && listTag !== "ul") flushList();
      listTag = "ul";
      list.push(inlineHtml(bullet[1]));
      continue;
    }
    const numbered = line.match(/^\s*\d+\.\s+(.+)$/);
    if (numbered) {
      if (list.length > 0 && listTag !== "ol") flushList();
      listTag = "ol";
      list.push(inlineHtml(numbered[1]));
      continue;
    }
    flushList();
    if (!line.trim()) continue;
    blocks.push(`<p>${inlineHtml(line)}</p>`);
  }
  if (fence) {
    blocks.push(`<pre><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
  }
  flushList();

  const title =
    markdown.match(/^#{1,6}\s+(.+)$/m)?.[1]?.trim() || "Document";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Georgia, serif; max-width: 42rem; margin: 2rem auto; line-height: 1.5; color: #1b1b1f; }
    h1, h2, h3 { font-family: Arial, sans-serif; }
    code { font-family: ui-monospace, Consolas, monospace; }
  </style>
</head>
<body>
${blocks.join("\n")}
</body>
</html>
`;
}

function pdfEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function pdfSafe(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");
}

function latin1Encode(value: string): Uint8Array {
  const out = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    out[index] = value.charCodeAt(index) & 0xff;
  }
  return out;
}

function wrapPdfLine(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];
  for (const word of words.slice(1)) {
    if (`${current} ${word}`.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

export function markdownToPdf(markdown: string): Uint8Array {
  const wrapped: { text: string; size: number }[] = [];
  for (const raw of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const heading = /^#{1,6}\s+/.test(raw);
    const text = stripInlineMarkdown(raw).trim();
    if (!text) {
      wrapped.push({ text: "", size: 11 });
      continue;
    }
    const size = heading ? 16 : 11;
    const width = heading ? 62 : 88;
    for (const piece of wrapPdfLine(text, width)) {
      wrapped.push({ text: piece, size });
    }
  }
  if (wrapped.length === 0) wrapped.push({ text: "Document", size: 16 });

  const pages: { text: string; size: number }[][] = [];
  let page: { text: string; size: number }[] = [];
  let y = 760;
  for (const line of wrapped) {
    const step = line.size + 6;
    if (y - step < 48) {
      pages.push(page);
      page = [];
      y = 760;
    }
    page.push(line);
    y -= step;
  }
  if (page.length > 0) pages.push(page);

  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontId = add(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  );
  const pageIds: number[] = [];
  const contentIds: number[] = [];

  for (const items of pages) {
    const commands = ["BT"];
    let cursor = 760;
    for (const item of items) {
      commands.push(`/F1 ${item.size} Tf`);
      commands.push(`1 0 0 1 48 ${cursor} Tm`);
      commands.push(`(${pdfEscape(pdfSafe(item.text))}) Tj`);
      cursor -= item.size + 6;
    }
    commands.push("ET");
    const stream = commands.join("\n");
    contentIds.push(
      add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`),
    );
  }

  const pagesId = objects.length + pages.length + 1;
  for (let index = 0; index < pages.length; index += 1) {
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${contentIds[index]} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
      ),
    );
  }
  const catalogPagesId = add(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
  );
  const catalogId = add(`<< /Type /Catalog /Pages ${catalogPagesId} 0 R >>`);

  const chunks: Uint8Array[] = [latin1Encode("%PDF-1.4\n")];
  const offsets = [0];
  let offset = chunks[0].length;
  objects.forEach((body, index) => {
    const obj = latin1Encode(`${index + 1} 0 obj\n${body}\nendobj\n`);
    offsets.push(offset);
    chunks.push(obj);
    offset += obj.length;
  });
  const xrefStart = offset;
  const xrefEntries = [
    "0000000000 65535 f \n",
    ...offsets
      .slice(1)
      .map((item) => `${String(item).padStart(10, "0")} 00000 n \n`),
  ].join("");
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    xrefEntries.slice(0, -1),
    "trailer",
    `<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>`,
    "startxref",
    String(xrefStart),
    "%%EOF",
  ].join("\n");
  chunks.push(latin1Encode(xref));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16(value: number): Uint8Array {
  return new Uint8Array([value & 255, (value >>> 8) & 255]);
}

function u32(value: number): Uint8Array {
  return new Uint8Array([
    value & 255,
    (value >>> 8) & 255,
    (value >>> 16) & 255,
    (value >>> 24) & 255,
  ]);
}

function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = concatBytes([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      name,
      file.data,
    ]);
    const central = concatBytes([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralDir = concatBytes(centrals);
  const end = concatBytes([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return concatBytes([...locals, centralDir, end]);
}

function wordParagraph(text: string, style?: string): string {
  const styleXml = style
    ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`
    : "";
  return `<w:p>${styleXml}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

export function markdownToDocx(markdown: string): Uint8Array {
  const encoder = new TextEncoder();
  const paragraphs = markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const heading = line.match(/^(#{1,6})\s+(.+)$/);
      if (heading) {
        const level = Math.min(heading[1].length, 3);
        return wordParagraph(stripInlineMarkdown(heading[2]), `Heading${level}`);
      }
      if (line.trim().startsWith("```")) return "";
      if (!line.trim()) return "<w:p/>";
      return wordParagraph(stripInlineMarkdown(line));
    })
    .join("");

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs}
    <w:sectPr/>
  </w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
</w:styles>`;

  return zipStore([
    { name: "[Content_Types].xml", data: encoder.encode(contentTypes) },
    { name: "_rels/.rels", data: encoder.encode(rels) },
    { name: "word/document.xml", data: encoder.encode(documentXml) },
    { name: "word/_rels/document.xml.rels", data: encoder.encode(documentRels) },
    { name: "word/styles.xml", data: encoder.encode(styles) },
  ]);
}

export function exportDocumentBody(
  markdown: string,
  format: DocumentFormatId,
): { mime: string; body: string | Uint8Array } {
  if (format === "html") {
    return { mime: FORMAT_MIME.html, body: markdownToHtml(markdown) };
  }
  if (format === "txt") {
    return { mime: FORMAT_MIME.txt, body: markdownToPlainText(markdown) };
  }
  if (format === "pdf") {
    return { mime: FORMAT_MIME.pdf, body: markdownToPdf(markdown) };
  }
  if (format === "docx") {
    return { mime: FORMAT_MIME.docx, body: markdownToDocx(markdown) };
  }
  return { mime: FORMAT_MIME.md, body: markdown };
}
