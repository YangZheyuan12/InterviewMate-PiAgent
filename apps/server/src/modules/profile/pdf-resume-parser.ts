import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { ProfileDomainError, invalidUpload } from "./profile.errors.js";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
export const MAX_RESUME_PAGES = 50;

export interface ExtractedResumePage {
  pageNumber: number;
  text: string;
}

export interface ExtractedResumeText {
  pageCount: number;
  pages: ExtractedResumePage[];
  text: string;
}

function normalizePageText(items: readonly unknown[]): string {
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

export function assertPdfUpload(
  buffer: Buffer,
  mimeType: string,
  originalFileName: string,
): void {
  if (buffer.length === 0) {
    throw invalidUpload("EMPTY_FILE", "The uploaded resume is empty");
  }
  if (buffer.length > MAX_RESUME_BYTES) {
    throw new ProfileDomainError(
      "UPLOAD_TOO_LARGE",
      `Resume PDF must not exceed ${MAX_RESUME_BYTES} bytes`,
      413,
    );
  }
  if (mimeType.toLowerCase() !== "application/pdf") {
    throw invalidUpload("UNSUPPORTED_FILE", "Resume must use the application/pdf MIME type");
  }
  if (!originalFileName.toLowerCase().endsWith(".pdf")) {
    throw invalidUpload("UNSUPPORTED_FILE", "Resume filename must end in .pdf");
  }

  const header = buffer.subarray(0, Math.min(buffer.length, 1_024)).toString("latin1");
  if (!header.includes("%PDF-")) {
    throw invalidUpload("INVALID_PDF", "File content is not a valid PDF document");
  }
}

export async function extractResumeText(buffer: Buffer): Promise<ExtractedResumeText> {
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const loadingTask = getDocument({
    data: bytes,
    useSystemFonts: true,
  });

  try {
    const document = await loadingTask.promise;
    if (document.numPages > MAX_RESUME_PAGES) {
      throw invalidUpload(
        "TOO_MANY_PAGES",
        `Resume PDF must not exceed ${MAX_RESUME_PAGES} pages`,
      );
    }

    const pages: ExtractedResumePage[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push({
        pageNumber,
        text: normalizePageText(content.items),
      });
      page.cleanup();
    }

    const text = pages
      .map((page) => `[Page ${page.pageNumber}]\n${page.text}`)
      .join("\n\n")
      .trim();
    if (!pages.some((page) => page.text.length > 0)) {
      throw invalidUpload(
        "PDF_TEXT_NOT_FOUND",
        "No selectable text was found in the PDF; scanned resumes are not supported yet",
      );
    }

    return { pageCount: document.numPages, pages, text };
  } catch (error: unknown) {
    if (error instanceof ProfileDomainError) {
      throw error;
    }
    throw new ProfileDomainError(
      "PDF_PARSE_FAILED",
      "The resume PDF could not be parsed",
      422,
      { cause: error },
    );
  } finally {
    await loadingTask.destroy();
  }
}
