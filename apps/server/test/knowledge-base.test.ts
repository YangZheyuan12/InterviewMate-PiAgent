import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import type { FastifyInstance } from "fastify";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSearchKnowledgeTool } from "../src/agent/tools/index.js";
import { createApp } from "../src/app.js";
import {
  createDatabaseClient,
  type PrismaClient,
} from "../src/infrastructure/database/index.js";
import { parseKnowledgeDocument } from "../src/modules/knowledge/index.js";
import {
  ProfileRepository,
  type ProfileDocumentAnalyzer,
} from "../src/modules/profile/index.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../prisma/migrations", import.meta.url),
);

const unusedAnalyzer: ProfileDocumentAnalyzer = {
  async analyzeResume() {
    throw new Error("Not used by Day 12 tests");
  },
  async analyzeJob() {
    throw new Error("Not used by Day 12 tests");
  },
};

async function applyMigrations(databaseUrl: string): Promise<void> {
  const entries = await readdir(migrationsDirectory, { withFileTypes: true });
  const factory = new PrismaBetterSqlite3({ url: databaseUrl });
  const connection = await factory.connect();
  try {
    for (const entry of entries
      .filter((candidate) => candidate.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name))) {
      const sql = await readFile(join(migrationsDirectory, entry.name, "migration.sql"), "utf8");
      await connection.executeScript(sql);
    }
  } finally {
    await connection.dispose();
  }
}

function buildMultipart(
  fields: Record<string, string>,
  file: { filename: string; mimeType: string; content: Buffer },
) {
  const boundary = "----InterviewMateDay12Boundary";
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
    ),
    file.content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return {
    payload: Buffer.concat(chunks),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

function buildTextPdf(text: string): Buffer {
  const escaped = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = `BT /F1 18 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

describe("Day 12 knowledge base", () => {
  let temporaryDirectory: string;
  let database: PrismaClient;
  let app: FastifyInstance;
  let userId: string;
  let otherUserId: string;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "interview-mate-day12-"));
    const databaseUrl = join(temporaryDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    const profiles = new ProfileRepository(database);
    userId = (await profiles.createUser({ email: "day12@example.com" })).id;
    otherUserId = (await profiles.createUser({ email: "day12-other@example.com" })).id;
    app = createApp({ database, profileAnalyzer: unusedAnalyzer });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await database.$disconnect();
    const resolvedDirectory = resolve(temporaryDirectory);
    if (
      resolvedDirectory.startsWith(resolve(tmpdir())) &&
      basename(resolvedDirectory).startsWith("interview-mate-day12-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("imports Markdown by section and returns attributed FTS5 results", async () => {
    const markdown = Buffer.from(
      "# Node.js Event Loop\n\nThe Node.js event loop schedules asynchronous callbacks.\n\nMicrotasks run before the next event loop phase.\n\n# Databases\n\nB-tree indexes reduce lookup work.",
    );
    const multipart = buildMultipart(
      { userId, name: "Backend Notes" },
      { filename: "backend.md", mimeType: "text/markdown", content: markdown },
    );
    const imported = await app.inject({ method: "POST", url: "/api/knowledge", ...multipart });

    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({
      document: { userId, name: "Backend Notes", originalFileName: "backend.md" },
      indexing: { chunkCount: 2 },
    });

    const search = await app.inject({
      method: "GET",
      url: `/api/knowledge?userId=${userId}&query=event%20loop`,
    });
    expect(search.statusCode).toBe(200);
    expect(search.json()).toMatchObject({
      query: "event loop",
      results: [
        {
          documentName: "Backend Notes",
          sectionTitle: "Node.js Event Loop",
          sourceLocation: expect.stringContaining("lines"),
          excerpt: expect.stringContaining("[event]"),
        },
      ],
    });

    const isolated = await app.inject({
      method: "GET",
      url: `/api/knowledge?userId=${otherUserId}&query=event%20loop`,
    });
    expect(isolated.json()).toEqual({ query: "event loop", results: [] });
  });

  it("lists indexed documents and rejects duplicate imports", async () => {
    const listed = await app.inject({
      method: "GET",
      url: `/api/knowledge/documents?userId=${userId}`,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({
      documents: [{ name: "Backend Notes", chunkCount: 2 }],
    });

    const duplicate = buildMultipart(
      { userId },
      {
        filename: "copy.md",
        mimeType: "text/markdown",
        content: Buffer.from(
          "# Node.js Event Loop\n\nThe Node.js event loop schedules asynchronous callbacks.\n\nMicrotasks run before the next event loop phase.\n\n# Databases\n\nB-tree indexes reduce lookup work.",
        ),
      },
    );
    const response = await app.inject({ method: "POST", url: "/api/knowledge", ...duplicate });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: "DOCUMENT_ALREADY_IMPORTED" } });
  });

  it("extracts PDF text into page-attributed chunks", async () => {
    const parsed = await parseKnowledgeDocument({
      buffer: buildTextPdf("Stream backpressure prevents unbounded buffering"),
      originalFileName: "streams.pdf",
      mimeType: "application/pdf",
    });
    expect(parsed).toMatchObject({
      name: "streams",
      pageCount: 1,
      chunks: [
        {
          sectionTitle: "Page 1",
          sourceLocation: "page 1, paragraphs 1",
          content: expect.stringContaining("backpressure"),
        },
      ],
    });
  });

  it("binds search_knowledge to the backend user scope and returns source metadata", async () => {
    const search = vi.fn(async () => ({
      query: "event loop",
      results: [
        {
          chunkId: "chunk-1",
          documentId: "document-1",
          documentName: "Backend Notes",
          sectionTitle: "Node.js Event Loop",
          sourceLocation: "lines 3-5",
          excerpt: "The [event] [loop] schedules callbacks.",
          score: 1,
        },
      ],
    }));
    const tool = createSearchKnowledgeTool({ userId, search });
    const result = await tool.execute(
      "tool-call-day12",
      { query: "event loop", limit: 3 },
      undefined,
      undefined,
      {} as Parameters<typeof tool.execute>[4],
    );

    expect(search).toHaveBeenCalledWith(userId, "event loop", 3);
    expect(result.details).toMatchObject({
      results: [{ documentName: "Backend Notes", sourceLocation: "lines 3-5" }],
    });
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("untrusted reference content"),
    });
  });
});
