import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import type { FastifyInstance } from "fastify";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  createDatabaseClient,
  type PrismaClient,
} from "../src/infrastructure/database/index.js";
import {
  ProfileRepository,
  type AnalyzeJobInput,
  type AnalyzeResumeInput,
  type ProfileDocumentAnalyzer,
} from "../src/modules/profile/index.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../prisma/migrations", import.meta.url),
);

const validResumeAnalysis = {
  technicalStack: ["TypeScript", "React"],
  projects: [
    {
      name: "InterviewMate",
      summary: "A technical interview training application.",
      technologies: ["TypeScript", "React"],
      highlights: ["Built a typed frontend"],
      deepDivePoints: ["Explain the application state design"],
    },
  ],
  technicalClaims: [
    {
      skill: "TypeScript",
      claim: "Used TypeScript in InterviewMate",
      evidence: "InterviewMate - TypeScript React",
    },
  ],
  potentialDeepDivePoints: ["How TypeScript types were designed"],
};

const validJobAnalysis = {
  responsibilities: ["Build backend APIs"],
  requirements: [
    {
      skill: "Node.js",
      description: "Experience building Node.js services",
      required: true,
    },
  ],
  preferredSkills: ["SQLite"],
  interviewFocusAreas: ["API design"],
};

class FakeProfileAnalyzer implements ProfileDocumentAnalyzer {
  resumeOutput: unknown = validResumeAnalysis;
  jobOutput: unknown = validJobAnalysis;
  resumeCalls: AnalyzeResumeInput[] = [];
  jobCalls: AnalyzeJobInput[] = [];

  async analyzeResume(input: AnalyzeResumeInput): Promise<unknown> {
    this.resumeCalls.push(input);
    return this.resumeOutput;
  }

  async analyzeJob(input: AnalyzeJobInput): Promise<unknown> {
    this.jobCalls.push(input);
    return this.jobOutput;
  }
}

async function applyMigrations(databaseUrl: string): Promise<void> {
  const migrationEntries = await readdir(migrationsDirectory, {
    withFileTypes: true,
  });
  const factory = new PrismaBetterSqlite3({ url: databaseUrl });
  const connection = await factory.connect();

  try {
    for (const entry of migrationEntries
      .filter((candidate) => candidate.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name))) {
      const sql = await readFile(
        join(migrationsDirectory, entry.name, "migration.sql"),
        "utf8",
      );
      await connection.executeScript(sql);
    }
  } finally {
    await connection.dispose();
  }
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
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  body += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

function buildMultipart(
  fields: Record<string, string>,
  file: { filename: string; mimeType: string; content: Buffer },
) {
  const boundary = "----InterviewMateDay5Boundary";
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

describe("Day 5 profile ingestion", () => {
  let temporaryDirectory: string;
  let uploadDirectory: string;
  let database: PrismaClient;
  let profiles: ProfileRepository;
  let analyzer: FakeProfileAnalyzer;
  let app: FastifyInstance;
  let userId: string;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "interview-mate-day5-"));
    uploadDirectory = join(temporaryDirectory, "uploads");
    const databaseUrl = join(temporaryDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    profiles = new ProfileRepository(database);
    const user = await profiles.createUser({ email: "day5@example.com" });
    userId = user.id;
    analyzer = new FakeProfileAnalyzer();
    app = createApp({
      database,
      profileAnalyzer: analyzer,
      resumeUploadRoot: uploadDirectory,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await database.$disconnect();
    const resolvedDirectory = resolve(temporaryDirectory);
    if (
      resolvedDirectory.startsWith(resolve(tmpdir())) &&
      basename(resolvedDirectory).startsWith("interview-mate-day5-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("uploads, parses, analyzes, stores, and persists a PDF resume", async () => {
    const multipart = buildMultipart(
      { userId, title: "Frontend Resume" },
      {
        filename: "candidate.pdf",
        mimeType: "application/pdf",
        content: buildTextPdf("InterviewMate - TypeScript React"),
      },
    );
    const response = await app.inject({
      method: "POST",
      url: "/api/profile/resume",
      ...multipart,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      resume: {
        userId,
        title: "Frontend Resume",
        originalFileName: "candidate.pdf",
      },
      extraction: { pageCount: 1 },
      analysis: { technicalStack: ["TypeScript", "React"] },
    });
    expect(analyzer.resumeCalls[0]?.pages[0]).toMatchObject({
      pageNumber: 1,
      text: expect.stringContaining("TypeScript React"),
    });

    const storedResume = await database.resume.findFirstOrThrow({
      where: { userId },
    });
    expect(storedResume.rawText).toContain("[Page 1]");
    expect(storedResume.parsedData).toMatchObject({
      technicalClaims: [{ skill: "TypeScript" }],
    });
    await expect(
      stat(join(uploadDirectory, storedResume.storagePath ?? "missing")),
    ).resolves.toMatchObject({ size: expect.any(Number) });
  });

  it("rejects a spoofed PDF before invoking the analyzer", async () => {
    const callCount = analyzer.resumeCalls.length;
    const multipart = buildMultipart(
      { userId },
      {
        filename: "not-a-pdf.pdf",
        mimeType: "application/pdf",
        content: Buffer.from("This is not a PDF"),
      },
    );
    const response = await app.inject({
      method: "POST",
      url: "/api/profile/resume",
      ...multipart,
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PDF" } });
    expect(analyzer.resumeCalls).toHaveLength(callCount);
  });

  it("analyzes and persists a target job description", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: {
        userId,
        title: "Backend Intern",
        company: "InterviewMate Labs",
        direction: "BACKEND_INTERN",
        description: "Build Node.js APIs. SQLite experience is preferred.",
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      job: { userId, direction: "BACKEND_INTERN" },
      analysis: { interviewFocusAreas: ["API design"] },
    });
    const job = await database.job.findFirstOrThrow({ where: { userId } });
    expect(job.parsedData).toMatchObject({
      requirements: [{ skill: "Node.js", required: true }],
    });
  });

  it("does not persist model output that fails the Zod schema", async () => {
    analyzer.jobOutput = { requirements: "not-an-array" };
    const jobsBefore = await database.job.count({ where: { userId } });
    const response = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: {
        userId,
        title: "AI Agent Intern",
        direction: "AI_AGENT_INTERN",
        description: "Develop tool-using agents with TypeScript.",
      },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: { code: "INVALID_ANALYSIS_OUTPUT" },
    });
    await expect(database.job.count({ where: { userId } })).resolves.toBe(jobsBefore);
  });
});
