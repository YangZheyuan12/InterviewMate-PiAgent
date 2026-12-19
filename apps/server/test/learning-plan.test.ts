import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import type { FastifyInstance } from "fastify";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  createDatabaseClient,
  type PrismaClient,
} from "../src/infrastructure/database/index.js";
import type {
  LearningPlanContext,
  LearningPlanGenerator,
} from "../src/modules/learning/index.js";
import type { ProfileDocumentAnalyzer } from "../src/modules/profile/index.js";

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

const unusedAnalyzer: ProfileDocumentAnalyzer = {
  async analyzeResume() {
    throw new Error("Not used by Day 14 tests");
  },
  async analyzeJob() {
    throw new Error("Not used by Day 14 tests");
  },
};

class ContextLearningPlanGenerator implements LearningPlanGenerator {
  invalidNext = false;

  async generate(context: LearningPlanContext) {
    const invalid = this.invalidNext;
    this.invalidNext = false;
    return {
      piSessionId: "pi-day14-learning-plan",
      plan: {
        title: "Backend knowledge-gap recovery plan",
        summary: "Review weak concepts in severity order and verify them with retests.",
        tasks: context.gaps.map((gap, index) => ({
          dayNumber: invalid && index === 0 ? context.durationDays + 1 : index + 1,
          priority:
            gap.severity === "HIGH"
              ? ("HIGH" as const)
              : gap.severity === "MEDIUM"
                ? ("MEDIUM" as const)
                : ("LOW" as const),
          title: `Review ${gap.knowledgeNodes[0] ?? gap.title}`,
          description: gap.summary,
          estimatedMinutes: 45,
          knowledgeNode: gap.knowledgeNodes[0] ?? gap.title,
          sourceGapIds: [gap.id],
          resources: [{ title: "Internal knowledge notes" }],
          retestQuestion: `Explain ${gap.knowledgeNodes[0] ?? gap.title} with an example.`,
        })),
      },
    };
  }
}

describe("Day 14 personalized learning plans", () => {
  let temporaryDirectory: string;
  let database: PrismaClient;
  let app: FastifyInstance;
  let userId: string;
  let otherUserId: string;
  let interviewId: string;
  let unfinishedInterviewId: string;
  let invalidInterviewId: string;
  let generator: ContextLearningPlanGenerator;

  async function createDiagnosticInterview(status: "PENDING" | "COMPLETED") {
    const interview = await database.interview.create({
      data: {
        userId,
        direction: "BACKEND_INTERN",
        mode: "COMPREHENSIVE",
        status,
        ...(status === "COMPLETED" ? { completedAt: new Date() } : {}),
      },
    });
    const turn = await database.interviewTurn.create({
      data: {
        interviewId: interview.id,
        turnNumber: 1,
        status: "EVALUATED",
        question: "Explain event-loop scheduling and microtasks.",
        answer: "Callbacks are always immediate.",
      },
    });
    if (status === "COMPLETED") {
      const nodeOne = await database.knowledgeNode.upsert({
        where: {
          userId_normalizedName: {
            userId,
            normalizedName: "node.js event loop",
          },
        },
        create: {
          userId,
          name: "Node.js Event Loop",
          normalizedName: "node.js event loop",
        },
        update: {},
      });
      const nodeTwo = await database.knowledgeNode.upsert({
        where: {
          userId_normalizedName: { userId, normalizedName: "microtask queue" },
        },
        create: {
          userId,
          name: "Microtask Queue",
          normalizedName: "microtask queue",
        },
        update: {},
      });
      await database.knowledgeGap.create({
        data: {
          userId,
          interviewId: interview.id,
          interviewTurnId: turn.id,
          type: "MISCONCEPTION",
          title: "Event-loop scheduling misconception",
          summary: "The answer treats every callback as immediate.",
          evidence: "Callbacks are always immediate.",
          severity: "HIGH",
          nodes: { create: { knowledgeNodeId: nodeOne.id } },
        },
      });
      await database.knowledgeGap.create({
        data: {
          userId,
          interviewId: interview.id,
          interviewTurnId: turn.id,
          type: "MISSING_KNOWLEDGE",
          title: "Missing microtask checkpoints",
          summary: "The answer omits microtask draining checkpoints.",
          evidence: "Microtasks were not mentioned.",
          severity: "MEDIUM",
          nodes: { create: { knowledgeNodeId: nodeTwo.id } },
        },
      });
    }
    return interview.id;
  }

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "interview-mate-day14-"));
    const databaseUrl = join(temporaryDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    userId = (
      await database.user.create({ data: { email: "day14@example.com" } })
    ).id;
    otherUserId = (
      await database.user.create({ data: { email: "day14-other@example.com" } })
    ).id;
    interviewId = await createDiagnosticInterview("COMPLETED");
    unfinishedInterviewId = await createDiagnosticInterview("PENDING");
    invalidInterviewId = await createDiagnosticInterview("COMPLETED");
    generator = new ContextLearningPlanGenerator();
    app = createApp({
      database,
      profileAnalyzer: unusedAnalyzer,
      learningPlanGenerator: generator,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await database.$disconnect();
    const resolvedDirectory = resolve(temporaryDirectory);
    if (
      resolvedDirectory.startsWith(resolve(tmpdir())) &&
      basename(resolvedDirectory).startsWith("interview-mate-day14-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("generates, validates, persists, and returns a daily plan", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/study-plans",
      payload: { userId, interviewId, durationDays: 7 },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      sourceInterviewId: interviewId,
      piSessionId: "pi-day14-learning-plan",
      status: "ACTIVE",
      durationDays: 7,
      tasks: [
        {
          dayNumber: 1,
          priority: "HIGH",
          status: "TODO",
          knowledgeNode: { name: "Node.js Event Loop" },
          retestQuestion: expect.any(String),
        },
        {
          dayNumber: 2,
          priority: "MEDIUM",
          knowledgeNode: { name: "Microtask Queue" },
        },
      ],
    });
    const planId = response.json().id as string;

    const listed = await app.inject({
      method: "GET",
      url: `/api/study-plans?userId=${userId}`,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toHaveLength(1);

    const hidden = await app.inject({
      method: "GET",
      url: `/api/study-plans/${planId}?userId=${otherUserId}`,
    });
    expect(hidden.statusCode).toBe(404);

    const [firstTask, secondTask] = response.json().tasks as Array<{ id: string }>;
    const firstCompleted = await app.inject({
      method: "PATCH",
      url: `/api/study-plans/${planId}/tasks/${firstTask!.id}`,
      payload: { userId, status: "COMPLETED", retestScore: 85 },
    });
    expect(firstCompleted.statusCode).toBe(200);
    expect(firstCompleted.json()).toMatchObject({ status: "ACTIVE" });
    const verified = await database.candidateSkill.findUniqueOrThrow({
      where: {
        userId_normalizedName: { userId, normalizedName: "node.js event loop" },
      },
    });
    expect(verified).toMatchObject({
      status: "VERIFIED",
      confidence: 0.85,
      source: "study-plan-retest",
    });

    const secondCompleted = await app.inject({
      method: "PATCH",
      url: `/api/study-plans/${planId}/tasks/${secondTask!.id}`,
      payload: { userId, status: "COMPLETED", retestScore: 55 },
    });
    expect(secondCompleted.statusCode).toBe(200);
    expect(secondCompleted.json()).toMatchObject({ status: "COMPLETED" });
    const weak = await database.candidateSkill.findUniqueOrThrow({
      where: {
        userId_normalizedName: { userId, normalizedName: "microtask queue" },
      },
    });
    expect(weak).toMatchObject({ status: "WEAK", confidence: 0.55 });

    const gaps = await database.knowledgeGap.findMany({
      where: { interviewId },
      orderBy: { severity: "asc" },
    });
    expect(gaps.find((gap) => gap.severity === "HIGH")?.status).toBe("RESOLVED");
    expect(gaps.find((gap) => gap.severity === "MEDIUM")?.status).toBe("OPEN");

    const reopen = await app.inject({
      method: "PATCH",
      url: `/api/study-plans/${planId}/tasks/${firstTask!.id}`,
      payload: { userId, status: "IN_PROGRESS" },
    });
    expect(reopen.statusCode).toBe(409);
    expect(reopen.json()).toMatchObject({
      error: { code: "STUDY_TASK_COMPLETED" },
    });

    const overwriteRetest = await app.inject({
      method: "PATCH",
      url: `/api/study-plans/${planId}/tasks/${firstTask!.id}`,
      payload: { userId, status: "COMPLETED", retestScore: 90 },
    });
    expect(overwriteRetest.statusCode).toBe(409);
    expect(overwriteRetest.json()).toMatchObject({
      error: { code: "RETEST_ALREADY_RECORDED" },
    });

    const crossUserUpdate = await app.inject({
      method: "PATCH",
      url: `/api/study-plans/${planId}/tasks/${firstTask!.id}`,
      payload: { userId: otherUserId, status: "COMPLETED", retestScore: 85 },
    });
    expect(crossUserUpdate.statusCode).toBe(404);
  });

  it("rejects unfinished interviews and duplicate plans", async () => {
    const unfinished = await app.inject({
      method: "POST",
      url: "/api/study-plans",
      payload: { userId, interviewId: unfinishedInterviewId },
    });
    expect(unfinished.statusCode).toBe(409);
    expect(unfinished.json()).toMatchObject({
      error: { code: "INTERVIEW_NOT_COMPLETED" },
    });

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/study-plans",
      payload: { userId, interviewId },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({
      error: { code: "STUDY_PLAN_EXISTS" },
    });
  });

  it("rejects out-of-range Agent output without writing a plan", async () => {
    generator.invalidNext = true;
    const response = await app.inject({
      method: "POST",
      url: "/api/study-plans",
      payload: { userId, interviewId: invalidInterviewId, durationDays: 2 },
    });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: { code: "INVALID_AGENT_OUTPUT" },
    });
    await expect(
      database.studyPlan.findUnique({
        where: { sourceInterviewId: invalidInterviewId },
      }),
    ).resolves.toBeNull();
  });
});
