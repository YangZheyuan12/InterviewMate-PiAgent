import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import type { FastifyInstance } from "fastify";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRecordKnowledgeGapTool } from "../src/agent/tools/index.js";
import { createApp } from "../src/app.js";
import {
  createDatabaseClient,
  type PrismaClient,
} from "../src/infrastructure/database/index.js";
import type {
  AnswerEvaluationContext,
  AnswerEvaluationResult,
  InterviewAnswerEvaluator,
  InterviewContext,
  InterviewQuestionGenerator,
} from "../src/modules/interview/index.js";
import {
  ProfileRepository,
  type ProfileDocumentAnalyzer,
} from "../src/modules/profile/index.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../prisma/migrations", import.meta.url),
);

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

const unusedAnalyzer: ProfileDocumentAnalyzer = {
  async analyzeResume() {
    throw new Error("Not used by Day 13 tests");
  },
  async analyzeJob() {
    throw new Error("Not used by Day 13 tests");
  },
};

class SingleQuestionGenerator implements InterviewQuestionGenerator {
  async generate(context: InterviewContext) {
    return {
      piSessionId: `pi-day13-question-${context.interview.id}`,
      question: {
        question: "How does the Node.js event loop schedule callbacks?",
        topic: "Node.js Event Loop",
        questionType: "FUNDAMENTAL" as const,
        difficulty: "INTERMEDIATE" as const,
        evidence: "The backend role requires Node.js runtime knowledge.",
        expectedKeyPoints: ["phases", "microtasks", "I/O callbacks"],
      },
    };
  }
}

class DiagnosticEvaluator implements InterviewAnswerEvaluator {
  private strongNext = false;

  useStrongResult(): void {
    this.strongNext = true;
  }

  async evaluate(
    _context: AnswerEvaluationContext,
  ): Promise<AnswerEvaluationResult> {
    if (this.strongNext) {
      this.strongNext = false;
      return {
        piSessionId: "pi-day13-strong-evaluation",
        analysis: {
          correctness: 92,
          completeness: 88,
          depth: 84,
          expression: 90,
          missingPoints: [],
          misconceptions: [],
          expressionIssues: [],
          nextAction: "finish",
        },
        knowledgeGaps: [],
      };
    }
    return {
      piSessionId: "pi-day13-evaluation",
      analysis: {
        correctness: 64,
        completeness: 62,
        depth: 55,
        expression: 58,
        missingPoints: ["event loop phase ordering"],
        misconceptions: ["All callbacks run immediately"],
        expressionIssues: ["The explanation lacks a clear sequence"],
        nextAction: "advance",
      },
      knowledgeGaps: [
        {
          type: "MISCONCEPTION",
          title: "Callback scheduling misconception",
          summary: "All callbacks run immediately",
          evidence: "The candidate said every callback runs immediately.",
          severity: "HIGH",
          knowledgeNodes: ["Node.js Event Loop", "Asynchronous Callbacks"],
        },
      ],
    };
  }
}

describe("Day 13 knowledge gaps and interview report", () => {
  let temporaryDirectory: string;
  let database: PrismaClient;
  let app: FastifyInstance;
  let userId: string;
  let otherUserId: string;
  let evaluator: DiagnosticEvaluator;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "interview-mate-day13-"));
    const databaseUrl = join(temporaryDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    const profiles = new ProfileRepository(database);
    userId = (await profiles.createUser({ email: "day13@example.com" })).id;
    otherUserId = (await profiles.createUser({ email: "day13-other@example.com" })).id;
    await profiles.createResume({
      userId,
      title: "Backend Resume",
      originalFileName: "backend.pdf",
      parsedData: {
        technicalStack: ["Node.js"],
        projects: [],
        technicalClaims: [],
        potentialDeepDivePoints: [],
      },
    });
    await profiles.createJob({
      userId,
      title: "Backend Intern",
      direction: "BACKEND_INTERN",
      description: "Build Node.js APIs.",
      parsedData: {
        responsibilities: ["Build APIs"],
        requirements: [],
        preferredSkills: [],
        interviewFocusAreas: ["Node.js runtime"],
      },
    });
    evaluator = new DiagnosticEvaluator();
    app = createApp({
      database,
      profileAnalyzer: unusedAnalyzer,
      questionGenerator: new SingleQuestionGenerator(),
      answerEvaluator: evaluator,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await database.$disconnect();
    const resolvedDirectory = resolve(temporaryDirectory);
    if (
      resolvedDirectory.startsWith(resolve(tmpdir())) &&
      basename(resolvedDirectory).startsWith("interview-mate-day13-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("persists validated gaps, node links, and a weak skill before generating the report", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { maxQuestions: 1, maxFollowUpsPerQuestion: 0 },
      },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    const completed = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: {
        userId,
        turnNumber: 1,
        answer: "Every callback runs immediately, and then the event loop handles the rest.",
      },
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toMatchObject({ status: "COMPLETED" });

    const gaps = await database.knowledgeGap.findMany({
      where: { interviewId },
      include: { nodes: { include: { knowledgeNode: true } } },
    });
    expect(gaps).toHaveLength(4);
    expect(gaps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "MISCONCEPTION", severity: "MEDIUM" }),
        expect.objectContaining({ type: "MISSING_KNOWLEDGE" }),
        expect.objectContaining({ type: "INSUFFICIENT_DEPTH" }),
        expect.objectContaining({ type: "EXPRESSION" }),
      ]),
    );
    const misconception = gaps.find((gap) => gap.type === "MISCONCEPTION");
    expect(misconception?.nodes.map((link) => link.knowledgeNode.name)).toEqual(
      expect.arrayContaining(["Node.js Event Loop", "Asynchronous Callbacks"]),
    );

    const skill = await database.candidateSkill.findUniqueOrThrow({
      where: {
        userId_normalizedName: {
          userId,
          normalizedName: "node.js event loop",
        },
      },
    });
    expect(skill).toMatchObject({ status: "WEAK", source: "interview" });
    expect(skill.evidence).toMatchObject({ interviewId });

    const report = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/report?userId=${userId}`,
    });
    expect(report.statusCode).toBe(200);
    expect(report.json()).toMatchObject({
      interview: { id: interviewId, status: "COMPLETED" },
      summary: {
        evaluatedTurns: 1,
        overallScore: 59.8,
        dimensions: {
          correctness: 64,
          completeness: 62,
          depth: 55,
          expression: 58,
        },
      },
      weaknesses: [
        { knowledgeArea: "Node.js Event Loop", status: "WEAK" },
      ],
    });
    expect(report.json().knowledgeGaps).toHaveLength(4);
    expect(report.json().knowledgeGaps[0]).toMatchObject({
      turnNumber: 1,
      knowledgeNodes: expect.any(Array),
    });

    const hidden = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/report?userId=${otherUserId}`,
    });
    expect(hidden.statusCode).toBe(404);
  });

  it("upgrades a previously weak topic to verified after a strong later interview", async () => {
    evaluator.useStrongResult();
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { maxQuestions: 1, maxFollowUpsPerQuestion: 0 },
      },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    const completed = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: {
        userId,
        turnNumber: 1,
        answer: "The event loop advances through phases and drains microtasks at defined checkpoints.",
      },
    });
    expect(completed.json()).toMatchObject({ status: "COMPLETED" });

    const skill = await database.candidateSkill.findUniqueOrThrow({
      where: {
        userId_normalizedName: {
          userId,
          normalizedName: "node.js event loop",
        },
      },
    });
    expect(skill).toMatchObject({ status: "VERIFIED", source: "interview" });
    expect(skill.confidence).toBeCloseTo(0.88);

    const report = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/report?userId=${userId}`,
    });
    expect(report.json()).toMatchObject({
      strengths: [
        { knowledgeArea: "Node.js Event Loop", status: "VERIFIED" },
      ],
      knowledgeGaps: [],
    });
  });

  it("rejects report generation before completion", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const response = await app.inject({
      method: "GET",
      url: `/api/interviews/${created.json().id as string}/report?userId=${userId}`,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: "INTERVIEW_REPORT_NOT_READY" },
    });
  });

  it("stages record_knowledge_gap output without exposing ownership fields to the model", async () => {
    const staged: unknown[] = [];
    const tool = createRecordKnowledgeGapTool({
      submitGap(gap) {
        staged.push(gap);
      },
    });
    expect(tool.name).toBe("record_knowledge_gap");
    expect(tool.parameters.properties).not.toHaveProperty("userId");
    const result = await tool.execute(
      "gap-call-day13",
      {
        type: "MISSING_KNOWLEDGE",
        title: "Missing microtask ordering",
        summary: "The answer omitted when microtasks are drained.",
        evidence: "The answer discussed callbacks but not microtasks.",
        severity: "MEDIUM",
        knowledgeNodes: ["Microtask Queue", "Event Loop"],
      },
      undefined,
      undefined,
      {} as Parameters<typeof tool.execute>[4],
    );
    expect(staged).toHaveLength(1);
    expect(result.details).toMatchObject({ accepted: true });
  });
});
