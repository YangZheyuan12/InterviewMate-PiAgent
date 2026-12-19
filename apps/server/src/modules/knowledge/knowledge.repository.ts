import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import type { KnowledgeChunkInput } from "./knowledge-document-parser.js";

export interface CreateKnowledgeDocumentInput {
  userId: string;
  name: string;
  originalFileName: string;
  mimeType: string;
  contentHash: string;
  rawText: string;
  pageCount?: number;
  chunks: KnowledgeChunkInput[];
}

interface KnowledgeSearchRow {
  chunkId: string;
  documentId: string;
  documentName: string;
  sectionTitle: string;
  sourceLocation: string;
  excerpt: string;
  rank: number;
}

export interface KnowledgeSearchResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  sectionTitle: string | null;
  sourceLocation: string;
  excerpt: string;
  score: number;
}

function createFtsQuery(query: string): string {
  const tokens = query
    .normalize("NFKC")
    .match(/[\p{L}\p{N}_]+/gu)
    ?.slice(0, 12);
  if (!tokens || tokens.length === 0) {
    return "";
  }
  return [...new Set(tokens)]
    .map((token) => `${JSON.stringify(token)}*`)
    .join(" AND ");
}

export class KnowledgeRepository {
  constructor(private readonly database: PrismaClient) {}

  findUserById(userId: string) {
    return this.database.user.findUnique({ where: { id: userId } });
  }

  findDocumentByHash(userId: string, contentHash: string) {
    return this.database.document.findFirst({ where: { userId, contentHash } });
  }

  createDocument(input: CreateKnowledgeDocumentInput) {
    return this.database.document.create({
      data: {
        userId: input.userId,
        name: input.name,
        originalFileName: input.originalFileName,
        mimeType: input.mimeType,
        contentHash: input.contentHash,
        rawText: input.rawText,
        ...(input.pageCount === undefined ? {} : { pageCount: input.pageCount }),
        chunks: {
          create: input.chunks.map((chunk) => ({
            ordinal: chunk.ordinal,
            ...(chunk.sectionTitle === undefined
              ? {}
              : { sectionTitle: chunk.sectionTitle }),
            sourceLocation: chunk.sourceLocation,
            content: chunk.content,
          })),
        },
      },
      include: { chunks: { orderBy: { ordinal: "asc" } } },
    });
  }

  listDocuments(userId: string) {
    return this.database.document.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        originalFileName: true,
        mimeType: true,
        pageCount: true,
        createdAt: true,
        _count: { select: { chunks: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async search(userId: string, query: string, limit: number): Promise<KnowledgeSearchResult[]> {
    const ftsQuery = createFtsQuery(query);
    if (!ftsQuery) {
      return [];
    }

    const rows = await this.database.$queryRaw<KnowledgeSearchRow[]>(Prisma.sql`
      SELECT
        f."chunkId" AS "chunkId",
        f."documentId" AS "documentId",
        f."documentName" AS "documentName",
        f."sectionTitle" AS "sectionTitle",
        c."sourceLocation" AS "sourceLocation",
        snippet("DocumentChunkFts", 0, '[', ']', ' … ', 28) AS "excerpt",
        bm25("DocumentChunkFts", 2.0, 1.0) AS "rank"
      FROM "DocumentChunkFts" AS f
      INNER JOIN "DocumentChunk" AS c ON c."id" = f."chunkId"
      WHERE "DocumentChunkFts" MATCH ${ftsQuery}
        AND f."userId" = ${userId}
      ORDER BY "rank" ASC
      LIMIT ${limit}
    `);

    return rows.map((row) => ({
      chunkId: row.chunkId,
      documentId: row.documentId,
      documentName: row.documentName,
      sectionTitle: row.sectionTitle || null,
      sourceLocation: row.sourceLocation,
      excerpt: row.excerpt,
      score: Number((1 / (1 + Math.abs(Number(row.rank)))).toFixed(6)),
    }));
  }
}
