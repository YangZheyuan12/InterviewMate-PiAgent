import { basename, extname } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { KnowledgeDomainError } from "./knowledge.errors.js";

export const MAX_KNOWLEDGE_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_KNOWLEDGE_PDF_PAGES = 100;
export const MAX_KNOWLEDGE_CHUNK_CHARACTERS = 1_200;

export interface KnowledgeChunkInput {
  ordinal: number;
  sectionTitle?: string;
  sourceLocation: string;
  content: string;
}

export interface ParsedKnowledgeDocument {
  name: string;
  originalFileName: string;
  mimeType: string;
  rawText: string;
  pageCount?: number;
  chunks: KnowledgeChunkInput[];
}

interface SourceParagraph {
  text: string;
  start: number;
  end: number;
}

interface SourceSection {
  title?: string;
  sourceKind: "lines" | "page";
  sourceNumber?: number;
  paragraphs: SourceParagraph[];
}

function safeFileName(value: string): string {
  const name = basename(value).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (name || "knowledge-document").slice(0, 255);
}

function defaultDocumentName(fileName: string): string {
  const extension = extname(fileName);
  return basename(fileName, extension).trim().slice(0, 200) || "Knowledge document";
}

function normalizedMimeType(value: string): string {
  return value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function isMarkdownFile(fileName: string, mimeType: string): boolean {
  const extension = extname(fileName).toLowerCase();
  const markdownMimeTypes = new Set([
    "text/markdown",
    "text/x-markdown",
    "text/plain",
    "application/octet-stream",
  ]);
  return (extension === ".md" || extension === ".markdown") && markdownMimeTypes.has(mimeType);
}

function normalizePdfPageText(items: readonly unknown[]): string {
  const lines: string[] = [];
  let currentLine = "";

  for (const item of items) {
    if (typeof item !== "object" || item === null || !("str" in item)) {
      continue;
    }
    const value = String(item.str).replace(/\s+/g, " ").trim();
    if (value) {
      currentLine = currentLine ? `${currentLine} ${value}` : value;
    }
    if ("hasEOL" in item && item.hasEOL === true && currentLine) {
      lines.push(currentLine);
      currentLine = "";
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines.join("\n").trim();
}

function markdownSections(text: string): SourceSection[] {
  const sections: SourceSection[] = [];
  let current: SourceSection = { sourceKind: "lines", paragraphs: [] };
  let paragraphLines: string[] = [];
  let paragraphStart = 1;

  const flushParagraph = (endLine: number) => {
    const paragraph = paragraphLines.join("\n").trim();
    if (paragraph) {
      current.paragraphs.push({ text: paragraph, start: paragraphStart, end: endLine });
    }
    paragraphLines = [];
  };
  const flushSection = () => {
    flushParagraph(Math.max(1, paragraphStart + paragraphLines.length - 1));
    if (current.paragraphs.length > 0) {
      sections.push(current);
    }
  };

  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flushParagraph(lineNumber - 1);
      flushSection();
      const title = heading[2]?.trim();
      current = {
        ...(title ? { title } : {}),
        sourceKind: "lines",
        paragraphs: [],
      };
      paragraphStart = lineNumber + 1;
      continue;
    }
    if (!line.trim()) {
      flushParagraph(lineNumber - 1);
      paragraphStart = lineNumber + 1;
      continue;
    }
    if (paragraphLines.length === 0) {
      paragraphStart = lineNumber;
    }
    paragraphLines.push(line);
  }
  flushParagraph(lines.length);
  if (current.paragraphs.length > 0) {
    sections.push(current);
  }
  return sections;
}

function pdfSections(pages: readonly { pageNumber: number; text: string }[]): SourceSection[] {
  return pages
    .map((page) => ({
      title: `Page ${page.pageNumber}`,
      sourceKind: "page" as const,
      sourceNumber: page.pageNumber,
      paragraphs: page.text
        .split(/\n\s*\n|\n/g)
        .map((text, index) => ({ text: text.trim(), start: index + 1, end: index + 1 }))
        .filter((paragraph) => paragraph.text.length > 0),
    }))
    .filter((section) => section.paragraphs.length > 0);
}

function splitLongParagraph(paragraph: SourceParagraph): SourceParagraph[] {
  if (paragraph.text.length <= MAX_KNOWLEDGE_CHUNK_CHARACTERS) {
    return [paragraph];
  }
  const parts: SourceParagraph[] = [];
  for (let offset = 0; offset < paragraph.text.length; offset += MAX_KNOWLEDGE_CHUNK_CHARACTERS) {
    parts.push({
      text: paragraph.text.slice(offset, offset + MAX_KNOWLEDGE_CHUNK_CHARACTERS),
      start: paragraph.start,
      end: paragraph.end,
    });
  }
  return parts;
}

function sourceLocation(section: SourceSection, first: SourceParagraph, last: SourceParagraph): string {
  if (section.sourceKind === "page") {
    const paragraphRange = first.start === last.end ? `${first.start}` : `${first.start}-${last.end}`;
    return `page ${section.sourceNumber ?? 1}, paragraphs ${paragraphRange}`;
  }
  const lineRange = first.start === last.end ? `${first.start}` : `${first.start}-${last.end}`;
  return `lines ${lineRange}`;
}

function chunkSections(sections: readonly SourceSection[]): KnowledgeChunkInput[] {
  const chunks: KnowledgeChunkInput[] = [];

  for (const section of sections) {
    let group: SourceParagraph[] = [];
    let groupLength = 0;
    const flush = () => {
      const first = group[0];
      const last = group.at(-1);
      if (!first || !last) {
        return;
      }
      chunks.push({
        ordinal: chunks.length,
        ...(section.title ? { sectionTitle: section.title } : {}),
        sourceLocation: sourceLocation(section, first, last),
        content: group.map((paragraph) => paragraph.text).join("\n\n"),
      });
      group = [];
      groupLength = 0;
    };

    for (const paragraph of section.paragraphs.flatMap(splitLongParagraph)) {
      const nextLength = groupLength + (group.length > 0 ? 2 : 0) + paragraph.text.length;
      if (group.length > 0 && nextLength > MAX_KNOWLEDGE_CHUNK_CHARACTERS) {
        flush();
      }
      group.push(paragraph);
      groupLength += (group.length > 1 ? 2 : 0) + paragraph.text.length;
    }
    flush();
  }
  return chunks;
}

async function parsePdf(buffer: Buffer) {
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const loadingTask = getDocument({ data: bytes, useSystemFonts: true });
  try {
    const document = await loadingTask.promise;
    if (document.numPages > MAX_KNOWLEDGE_PDF_PAGES) {
      throw new KnowledgeDomainError(
        "TOO_MANY_PAGES",
        `Knowledge PDF must not exceed ${MAX_KNOWLEDGE_PDF_PAGES} pages`,
        422,
      );
    }
    const pages: { pageNumber: number; text: string }[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push({ pageNumber, text: normalizePdfPageText(content.items) });
      page.cleanup();
    }
    if (!pages.some((page) => page.text.length > 0)) {
      throw new KnowledgeDomainError(
        "PDF_TEXT_NOT_FOUND",
        "No selectable text was found in the PDF; scanned documents are not supported yet",
        422,
      );
    }
    return {
      pageCount: document.numPages,
      rawText: pages.map((page) => `[Page ${page.pageNumber}]\n${page.text}`).join("\n\n"),
      sections: pdfSections(pages),
    };
  } catch (error: unknown) {
    if (error instanceof KnowledgeDomainError) {
      throw error;
    }
    throw new KnowledgeDomainError(
      "PDF_PARSE_FAILED",
      "The knowledge PDF could not be parsed",
      422,
      { cause: error },
    );
  } finally {
    await loadingTask.destroy();
  }
}

export async function parseKnowledgeDocument(input: {
  buffer: Buffer;
  originalFileName: string;
  mimeType: string;
  name?: string;
}): Promise<ParsedKnowledgeDocument> {
  if (input.buffer.length === 0) {
    throw new KnowledgeDomainError("EMPTY_FILE", "The uploaded document is empty", 422);
  }
  if (input.buffer.length > MAX_KNOWLEDGE_DOCUMENT_BYTES) {
    throw new KnowledgeDomainError(
      "UPLOAD_TOO_LARGE",
      `Knowledge document must not exceed ${MAX_KNOWLEDGE_DOCUMENT_BYTES} bytes`,
      413,
    );
  }

  const originalFileName = safeFileName(input.originalFileName);
  const mimeType = normalizedMimeType(input.mimeType);
  const name = input.name?.trim().slice(0, 200) || defaultDocumentName(originalFileName);
  let rawText: string;
  let pageCount: number | undefined;
  let sections: SourceSection[];

  if (originalFileName.toLowerCase().endsWith(".pdf") && mimeType === "application/pdf") {
    const header = input.buffer.subarray(0, Math.min(input.buffer.length, 1_024)).toString("latin1");
    if (!header.includes("%PDF-")) {
      throw new KnowledgeDomainError("INVALID_PDF", "File content is not a valid PDF document", 422);
    }
    const parsed = await parsePdf(input.buffer);
    rawText = parsed.rawText;
    pageCount = parsed.pageCount;
    sections = parsed.sections;
  } else if (isMarkdownFile(originalFileName, mimeType)) {
    try {
      rawText = new TextDecoder("utf-8", { fatal: true })
        .decode(input.buffer)
        .replace(/^\uFEFF/, "")
        .replace(/\r\n?/g, "\n")
        .trim();
    } catch (error: unknown) {
      throw new KnowledgeDomainError(
        "INVALID_MARKDOWN_ENCODING",
        "Markdown documents must use UTF-8 encoding",
        422,
        { cause: error },
      );
    }
    sections = markdownSections(rawText);
  } else {
    throw new KnowledgeDomainError(
      "UNSUPPORTED_FILE",
      "Knowledge documents must be PDF or Markdown files",
      415,
    );
  }

  const chunks = chunkSections(sections);
  if (!rawText || chunks.length === 0) {
    throw new KnowledgeDomainError(
      "DOCUMENT_TEXT_NOT_FOUND",
      "No indexable text was found in the document",
      422,
    );
  }

  return {
    name,
    originalFileName,
    mimeType,
    rawText,
    ...(pageCount === undefined ? {} : { pageCount }),
    chunks,
  };
}
