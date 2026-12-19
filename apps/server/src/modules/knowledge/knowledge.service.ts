import { createHash } from "node:crypto";
import { KnowledgeDomainError } from "./knowledge.errors.js";
import { parseKnowledgeDocument } from "./knowledge-document-parser.js";
import {
  KnowledgeRepository,
  type KnowledgeSearchResult,
} from "./knowledge.repository.js";

export interface ImportKnowledgeDocumentInput {
  userId: string;
  name?: string;
  originalFileName: string;
  mimeType: string;
  buffer: Buffer;
}

export class KnowledgeService {
  constructor(private readonly repository: KnowledgeRepository) {}

  async importDocument(input: ImportKnowledgeDocumentInput) {
    await this.assertUserExists(input.userId);
    const contentHash = createHash("sha256").update(input.buffer).digest("hex");
    const parsed = await parseKnowledgeDocument(input);
    const existing = await this.repository.findDocumentByHash(input.userId, contentHash);
    if (existing) {
      throw new KnowledgeDomainError(
        "DOCUMENT_ALREADY_IMPORTED",
        "This document has already been imported for the candidate",
        409,
      );
    }

    const document = await this.repository.createDocument({
      userId: input.userId,
      name: parsed.name,
      originalFileName: parsed.originalFileName,
      mimeType: parsed.mimeType,
      contentHash,
      rawText: parsed.rawText,
      ...(parsed.pageCount === undefined ? {} : { pageCount: parsed.pageCount }),
      chunks: parsed.chunks,
    });

    return {
      document: {
        id: document.id,
        userId: document.userId,
        name: document.name,
        originalFileName: document.originalFileName,
        mimeType: document.mimeType,
        pageCount: document.pageCount,
        createdAt: document.createdAt,
      },
      indexing: {
        chunkCount: document.chunks.length,
        characterCount: parsed.rawText.length,
      },
    };
  }

  async listDocuments(userId: string) {
    await this.assertUserExists(userId);
    const documents = await this.repository.listDocuments(userId);
    return {
      documents: documents.map(({ _count, ...document }) => ({
        ...document,
        chunkCount: _count.chunks,
      })),
    };
  }

  async search(
    userId: string,
    query: string,
    limit = 8,
  ): Promise<{ query: string; results: KnowledgeSearchResult[] }> {
    await this.assertUserExists(userId);
    const results = await this.repository.search(userId, query, limit);
    return { query, results };
  }

  private async assertUserExists(userId: string): Promise<void> {
    if (!(await this.repository.findUserById(userId))) {
      throw new KnowledgeDomainError("USER_NOT_FOUND", "User was not found", 404);
    }
  }
}
