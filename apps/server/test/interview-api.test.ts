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
  AnswerEvaluationContext,
  AnswerAnalysis,
  InterviewContext,
  InterviewAgentExecutionOptions,
  InterviewAnswerEvaluator,
  InterviewQuestionGenerator,
} from "../src/modules/interview/index.js";
import {
  ProfileRepository,
  type ProfileDocumentAnalyzer,
} from "../src/modules/profile/index.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../prisma/migrations", import.meta.url),
);

const unusedAnalyzer: ProfileDocumentAnalyzer = {
  async analyzeResume() {
    throw new Error("Not used by Day 7 tests");
  },
  async analyzeJob() {
    throw new Error("Not used by Day 7 tests");
  },
};

class FakeQuestionGenerator implements InterviewQuestionGenerator {
  readonly contexts: InterviewContext[] = [];
  failNext = false;

  async generate(context: InterviewContext) {
    this.contexts.push(context);
    if (this.failNext) {
      this.failNext = false;
      throw new Error("Synthetic question generation failure");
    }
    const isFirstQuestion = context.history.length === 0;
    return {
      piSessionId: `pi-day8-${context.interview.id}`,
      question: {
        question: isFirstQuestion
          ? "How does the Node.js event loop schedule asynchronous work?"
          : `How would you diagnose database query latency after ${context.history.length} prior turns?`,
        topic: isFirstQuestion ? "Node.js event loop" : "Database performance",
        questionType: "FUNDAMENTAL" as const,
        difficulty: "INTERMEDIATE" as const,
        evidence: isFirstQuestion
          ? "The target backend role requires Node.js knowledge."
          : "The target backend role requires reliable API performance.",
        expectedKeyPoints: isFirstQuestion
          ? ["event loop phases", "microtasks", "I/O callbacks"]
          : ["query plan", "indexes", "measurement"],
      },
    };
  }
}

class FakeAnswerEvaluator implements InterviewAnswerEvaluator {
  readonly contexts: AnswerEvaluationContext[] = [];
  failNext = false;
  nextAnalysis: AnswerAnalysis | undefined;
  private blockNext = false;
  private evaluationStarted: (() => void) | undefined;

  blockNextEvaluation(): Promise<void> {
    this.blockNext = true;
    return new Promise((resolve) => {
      this.evaluationStarted = resolve;
    });
  }

  async evaluate(
    context: AnswerEvaluationContext,
    options: InterviewAgentExecutionOptions = {},
  ) {
    this.contexts.push(context);
    if (this.failNext) {
      this.failNext = false;
      throw new Error("Synthetic answer evaluation failure");
    }
    if (this.blockNext) {
      this.blockNext = false;
      this.evaluationStarted?.();
      this.evaluationStarted = undefined;
      await new Promise<never>((_resolve, reject) => {
        if (options.signal?.aborted) {
          reject(new Error("Synthetic evaluation aborted"));
          return;
        }
        options.signal?.addEventListener(
          "abort",
          () => reject(new Error("Synthetic evaluation aborted")),
          { once: true },
        );
      });
    }
    const defaultAnalysis: AnswerAnalysis = {
      correctness: 82,
      completeness: 68,
      depth: 61,
      expression: 88,
      missingPoints: ["macrotask phase ordering"],
      misconceptions: [],
      expressionIssues: ["Could distinguish microtasks more explicitly"],
      nextAction: "deepen",
      nextQuestion: "How are microtasks ordered relative to I/O callbacks?",
    };
    const analysis = this.nextAnalysis ?? defaultAnalysis;
    this.nextAnalysis = undefined;
    return {
      piSessionId: `pi-evaluation-${context.interview.id}-${context.turn.turnNumber}`,
      analysis,
    };
  }
}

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

describe("Day 10 interview orchestration API", () => {
  let temporaryDirectory: string;
  let database: PrismaClient;
  let profiles: ProfileRepository;
  let app: FastifyInstance;
  let questionGenerator: FakeQuestionGenerator;
  let answerEvaluator: FakeAnswerEvaluator;
  let userId: string;
  let otherUserId: string;
  let resumeId: string;
  let jobId: string;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "interview-mate-day7-"));
    const databaseUrl = join(temporaryDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    profiles = new ProfileRepository(database);
    questionGenerator = new FakeQuestionGenerator();
    answerEvaluator = new FakeAnswerEvaluator();
    app = createApp({
      database,
      profileAnalyzer: unusedAnalyzer,
      questionGenerator,
      answerEvaluator,
      agentOperationTimeoutMs: 1_000,
      resumeUploadRoot: join(temporaryDirectory, "uploads"),
    });
    await app.ready();

    const user = await profiles.createUser({ email: "day7@example.com" });
    const otherUser = await profiles.createUser({ email: "day7-other@example.com" });
    userId = user.id;
    otherUserId = otherUser.id;
    const resume = await profiles.createResume({
      userId,
      title: "Backend Resume",
      originalFileName: "resume.pdf",
      parsedData: {
        technicalStack: ["Node.js", "TypeScript"],
        projects: [],
        technicalClaims: [],
        potentialDeepDivePoints: [],
      },
    });
    resumeId = resume.id;
    const job = await profiles.createJob({
      userId,
      title: "Backend Intern",
      direction: "BACKEND_INTERN",
      description: "Build reliable Node.js APIs",
      parsedData: {
        responsibilities: ["Build reliable APIs"],
        requirements: [
          {
            skill: "Node.js",
            description: "Understand the Node.js runtime",
            required: true,
          },
        ],
        preferredSkills: [],
        interviewFocusAreas: ["Event loop"],
      },
    });
    jobId = job.id;
  });

  afterAll(async () => {
    await app.close();
    await database.$disconnect();
    const resolvedDirectory = resolve(temporaryDirectory);
    if (
      resolvedDirectory.startsWith(resolve(tmpdir())) &&
      basename(resolvedDirectory).startsWith("interview-mate-day7-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("creates and returns an owned interview", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        resumeId,
        jobId,
        title: "Backend practice",
        direction: "BACKEND_INTERN",
        mode: "COMPREHENSIVE",
        config: { maxQuestions: 8 },
      },
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      userId,
      resumeId,
      jobId,
      status: "PENDING",
      version: 0,
      config: {
        maxQuestions: 8,
        maxFollowUpsPerQuestion: 2,
        durationMinutes: 45,
        knowledgeAreas: [],
      },
    });

    const interviewId = created.json().id as string;
    const fetched = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}?userId=${userId}`,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ id: interviewId, turns: [] });

    const listed = await app.inject({
      method: "GET",
      url: `/api/interviews?userId=${userId}&limit=5`,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: interviewId,
          title: "Backend practice",
          _count: { turns: 0, knowledgeGaps: 0 },
        }),
      ]),
    );

    const hiddenFromOtherUser = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}?userId=${otherUserId}`,
    });
    expect(hiddenFromOtherUser.statusCode).toBe(404);
  });

  it("serializes concurrent starts and rejects the stale operation", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;

    const results = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/interviews/${interviewId}/start`,
        payload: { userId },
      }),
      app.inject({
        method: "POST",
        url: `/api/interviews/${interviewId}/start`,
        payload: { userId },
      }),
    ]);

    expect(results.map((response) => response.statusCode).sort()).toEqual([
      200, 409,
    ]);
    expect(results.find((response) => response.statusCode === 409)?.json()).toMatchObject({
      error: { code: "INVALID_INTERVIEW_TRANSITION" },
    });
    const persisted = await database.interview.findUniqueOrThrow({
      where: { id: interviewId },
      include: { agentSession: true },
    });
    expect(persisted).toMatchObject({
      status: "WAITING_ANSWER",
      version: 2,
      currentTurnNumber: 1,
    });
    expect(persisted.startedAt).toBeInstanceOf(Date);
    expect(persisted.agentSession).toMatchObject({
      userId,
      piSessionId: `pi-day8-${interviewId}`,
      status: "COMPLETED",
      metadata: {
        interviewId,
        operation: "question_generation",
        turnNumber: 1,
      },
    });
    const generatedTurn = await database.interviewTurn.findFirstOrThrow({
      where: { interviewId },
    });
    expect(generatedTurn).toMatchObject({
      turnNumber: 1,
      status: "ASKED",
      knowledgeArea: "Node.js event loop",
    });
    expect(generatedTurn.metadata).toMatchObject({
      expectedKeyPoints: ["event loop phases", "microtasks", "I/O callbacks"],
      piSessionId: `pi-day8-${interviewId}`,
    });
    const successfulStart = results.find((response) => response.statusCode === 200);
    expect(successfulStart?.json().turns[0]).not.toHaveProperty("metadata");
    expect(questionGenerator.contexts.at(-1)).toMatchObject({
      interview: { direction: "BACKEND_INTERN", mode: "COMPREHENSIVE" },
      candidate: {
        skills: {
          claimedSkills: expect.arrayContaining([
            expect.objectContaining({ name: "Node.js" }),
          ]),
        },
      },
    });

    const aborted = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/abort`,
      payload: { userId },
    });
    expect(aborted.statusCode).toBe(200);
    expect(aborted.json()).toMatchObject({ status: "CANCELLED", version: 3 });

    const repeatedAbort = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/abort`,
      payload: { userId },
    });
    expect(repeatedAbort.statusCode).toBe(409);
  });

  it("persists turns and one structured evaluation per turn", async () => {
    const interview = await database.interview.create({
      data: {
        userId,
        direction: "BACKEND_INTERN",
        mode: "FUNDAMENTALS",
        status: "WAITING_ANSWER",
      },
    });
    const turn = await database.interviewTurn.create({
      data: {
        interviewId: interview.id,
        turnNumber: 1,
        status: "EVALUATED",
        question: "What is the Node.js event loop?",
        answer: "It coordinates asynchronous callbacks.",
      },
    });
    await database.evaluation.create({
      data: {
        interviewTurnId: turn.id,
        correctness: 0.8,
        completeness: 0.6,
        depth: 0.5,
        expression: 0.9,
        missingPoints: ["event loop phases"],
        misconceptions: [],
        nextAction: "deepen",
      },
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/interviews/${interview.id}?userId=${userId}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      turns: [
        {
          turnNumber: 1,
          evaluation: {
            correctness: 0.8,
            missingPoints: ["event loop phases"],
            nextAction: "deepen",
          },
        },
      ],
    });
  });

  it("submits an answer and persists a validated four-dimension evaluation", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;
    const started = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    expect(started.statusCode).toBe(200);

    const response = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: {
        userId,
        turnNumber: 1,
        answer:
          "The event loop executes callbacks by phase, while promise microtasks run between callback work before continuing.",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      id: interviewId,
      status: "WAITING_ANSWER",
      version: 6,
      currentTurnNumber: 2,
      turns: [
        {
          turnNumber: 1,
          status: "EVALUATED",
          evaluation: {
            correctness: 82,
            completeness: 68,
            depth: 61,
            expression: 88,
            missingPoints: ["macrotask phase ordering"],
            misconceptions: [],
            nextAction: "deepen",
            nextQuestion: "How are microtasks ordered relative to I/O callbacks?",
          },
        },
        {
          turnNumber: 2,
          status: "ASKED",
          questionType: "FOLLOW_UP",
          knowledgeArea: "Node.js event loop",
          question: "How are microtasks ordered relative to I/O callbacks?",
          evaluation: null,
        },
      ],
    });
    expect(response.json().turns[0].evaluation).not.toHaveProperty("rawAnalysis");
    expect(answerEvaluator.contexts.at(-1)).toMatchObject({
      interview: { id: interviewId, direction: "BACKEND_INTERN" },
      turn: {
        turnNumber: 1,
        expectedKeyPoints: ["event loop phases", "microtasks", "I/O callbacks"],
      },
    });

    const persisted = await database.evaluation.findFirstOrThrow({
      where: { interviewTurn: { interviewId } },
    });
    expect(persisted.rawAnalysis).toEqual({
      piSessionId: `pi-evaluation-${interviewId}-1`,
    });
    const evaluationSession = await database.agentSession.findUniqueOrThrow({
      where: { piSessionId: `pi-evaluation-${interviewId}-1` },
    });
    expect(evaluationSession).toMatchObject({
      userId,
      status: "COMPLETED",
      metadata: {
        interviewId,
        operation: "answer_evaluation",
        interviewTurnId: expect.any(String),
      },
    });

    const repeated = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: {
        userId,
        turnNumber: 1,
        answer: "A stale repeated answer must be rejected.",
      },
    });
    expect(repeated.statusCode).toBe(409);
    expect(repeated.json()).toMatchObject({
      error: { code: "STALE_INTERVIEW_TURN" },
    });
  });

  it("moves to a new primary topic when evaluation requests advance", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { maxQuestions: 2, maxFollowUpsPerQuestion: 0 },
      },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    answerEvaluator.nextAnalysis = {
      correctness: 85,
      completeness: 80,
      depth: 75,
      expression: 88,
      missingPoints: [],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "advance",
    };

    const response = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 1, answer: "A complete technical answer." },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "WAITING_ANSWER",
      version: 5,
      currentTurnNumber: 2,
      turns: [
        { turnNumber: 1, status: "EVALUATED" },
        {
          turnNumber: 2,
          status: "ASKED",
          questionType: "FUNDAMENTAL",
          knowledgeArea: "Database performance",
        },
      ],
    });
    expect(questionGenerator.contexts.at(-1)?.history).toHaveLength(1);
  });

  it("enforces the per-topic follow-up limit before changing topic", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { maxQuestions: 2, maxFollowUpsPerQuestion: 1 },
      },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    const firstAnswer = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 1, answer: "A shallow first answer." },
    });
    expect(firstAnswer.json()).toMatchObject({
      status: "WAITING_ANSWER",
      currentTurnNumber: 2,
      turns: [{ turnNumber: 1 }, { turnNumber: 2, questionType: "FOLLOW_UP" }],
    });

    const secondAnswer = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 2, answer: "A still shallow follow-up." },
    });

    expect(secondAnswer.statusCode).toBe(200);
    expect(secondAnswer.json()).toMatchObject({
      status: "WAITING_ANSWER",
      currentTurnNumber: 3,
      turns: [
        { turnNumber: 1 },
        { turnNumber: 2, questionType: "FOLLOW_UP", status: "EVALUATED" },
        {
          turnNumber: 3,
          questionType: "FUNDAMENTAL",
          knowledgeArea: "Database performance",
          status: "ASKED",
        },
      ],
    });
  });

  it("completes when the model finishes or a hard interview limit is reached", async () => {
    const finished = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const finishedId = finished.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${finishedId}/start`,
      payload: { userId },
    });
    answerEvaluator.nextAnalysis = {
      correctness: 92,
      completeness: 90,
      depth: 86,
      expression: 91,
      missingPoints: [],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "finish",
    };
    const finishResponse = await app.inject({
      method: "POST",
      url: `/api/interviews/${finishedId}/answer`,
      payload: { userId, turnNumber: 1, answer: "A strong final answer." },
    });
    expect(finishResponse.json()).toMatchObject({
      status: "COMPLETED",
      version: 5,
    });
    expect(finishResponse.json().completedAt).toBeTruthy();

    const limited = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { maxQuestions: 1, maxFollowUpsPerQuestion: 0 },
      },
    });
    const limitedId = limited.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${limitedId}/start`,
      payload: { userId },
    });
    answerEvaluator.nextAnalysis = {
      correctness: 80,
      completeness: 80,
      depth: 70,
      expression: 85,
      missingPoints: [],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "advance",
    };
    const limitResponse = await app.inject({
      method: "POST",
      url: `/api/interviews/${limitedId}/answer`,
      payload: { userId, turnNumber: 1, answer: "Enough for one configured question." },
    });
    expect(limitResponse.json()).toMatchObject({
      status: "COMPLETED",
      currentTurnNumber: 1,
    });
  });

  it("stops when the configured interview duration has elapsed", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { durationMinutes: 5 },
      },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    await database.interview.update({
      where: { id: interviewId },
      data: { startedAt: new Date(Date.now() - 6 * 60_000) },
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 1, answer: "The time limit has elapsed." },
    });
    expect(response.json()).toMatchObject({ status: "COMPLETED" });
  });

  it("keeps an evaluated turn retryable when next-question generation fails", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        direction: "BACKEND_INTERN",
        config: { maxQuestions: 2, maxFollowUpsPerQuestion: 0 },
      },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    answerEvaluator.nextAnalysis = {
      correctness: 80,
      completeness: 75,
      depth: 70,
      expression: 85,
      missingPoints: [],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "advance",
    };
    questionGenerator.failNext = true;

    const failed = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 1, answer: "Save this before generating the next topic." },
    });
    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({
      error: { code: "NEXT_QUESTION_GENERATION_FAILED" },
    });
    const retryable = await database.interview.findUniqueOrThrow({
      where: { id: interviewId },
      include: { turns: { include: { evaluation: true } } },
    });
    expect(retryable).toMatchObject({ status: "EVALUATING", version: 4 });
    expect(retryable.turns[0]?.evaluation).not.toBeNull();

    const recovered = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/next`,
      payload: { userId },
    });
    expect(recovered.statusCode).toBe(200);
    expect(recovered.json()).toMatchObject({
      status: "WAITING_ANSWER",
      currentTurnNumber: 2,
    });
  });

  it("aborts an active Agent evaluation before cancelling the interview", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    const evaluationStarted = answerEvaluator.blockNextEvaluation();
    const answerRequest = app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 1, answer: "Abort this long-running evaluation." },
    });
    await evaluationStarted;
    const abortRequest = app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/abort`,
      payload: { userId },
    });

    const [answerResponse, abortResponse] = await Promise.all([
      answerRequest,
      abortRequest,
    ]);
    expect(answerResponse.statusCode).toBe(409);
    expect(answerResponse.json()).toMatchObject({
      error: { code: "INTERVIEW_OPERATION_ABORTED" },
    });
    expect(abortResponse.statusCode).toBe(200);
    expect(abortResponse.json()).toMatchObject({
      status: "CANCELLED",
      version: 4,
    });
  });

  it("times out a stalled Agent evaluation and releases the interview lock", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });

    const evaluationStarted = answerEvaluator.blockNextEvaluation();
    const answerRequest = app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: {
        userId,
        turnNumber: 1,
        answer: "This evaluation intentionally stalls for the timeout test.",
      },
    });
    await evaluationStarted;

    const timedOut = await answerRequest;
    expect(timedOut.statusCode).toBe(504);
    expect(timedOut.json()).toMatchObject({
      error: { code: "AGENT_OPERATION_TIMEOUT" },
    });

    const readable = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}?userId=${userId}`,
    });
    expect(readable.statusCode).toBe(200);
    expect(readable.json()).toMatchObject({ status: "FAILED" });
  });

  it("replays ordered SSE business events and resumes after Last-Event-ID", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    answerEvaluator.nextAnalysis = {
      correctness: 92,
      completeness: 90,
      depth: 88,
      expression: 91,
      missingPoints: [],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "finish",
    };
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: { userId, turnNumber: 1, answer: "A complete final response." },
    });

    const replay = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/events?userId=${userId}`,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.headers["content-type"]).toContain("text/event-stream");
    const replayEvents = replay.body
      .split("\n\n")
      .map((block) => block.split("\n").find((line) => line.startsWith("data: ")))
      .filter((line): line is string => line !== undefined)
      .map((line) => JSON.parse(line.slice(6)) as { id: number; type: string });
    expect(replayEvents.map((event) => event.type)).toEqual([
      "interview.started",
      "question.generated",
      "answer.received",
      "evaluation.completed",
      "interview.completed",
    ]);
    expect(replayEvents.map((event) => event.id)).toEqual(
      [...replayEvents.map((event) => event.id)].sort((left, right) => left - right),
    );

    const evaluationEvent = replayEvents.find(
      (event) => event.type === "evaluation.completed",
    );
    expect(evaluationEvent).toBeDefined();
    const resumed = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/events?userId=${userId}`,
      headers: { "last-event-id": String(evaluationEvent?.id) },
    });
    const resumedData = resumed.body
      .split("\n")
      .find((line) => line.startsWith("data: "));
    expect(resumedData).toBeDefined();
    expect(JSON.parse(resumedData!.slice(6))).toMatchObject({
      type: "interview.completed",
    });

    const resumedByQuery = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/events?userId=${userId}&lastEventId=${evaluationEvent?.id}`,
    });
    const queryEvents = resumedByQuery.body
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)) as { id: number; type: string });
    expect(queryEvents).toHaveLength(1);
    expect(queryEvents[0]).toMatchObject({ type: "interview.completed" });

    const invalidCursor = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/events?userId=${userId}`,
      headers: { "last-event-id": "not-a-number" },
    });
    expect(invalidCursor.statusCode).toBe(400);
    expect(invalidCursor.json()).toMatchObject({
      error: { code: "INVALID_LAST_EVENT_ID" },
    });

    const hidden = await app.inject({
      method: "GET",
      url: `/api/interviews/${interviewId}/events?userId=${otherUserId}`,
    });
    expect(hidden.statusCode).toBe(404);
  });

  it("marks the interview failed when Pi cannot evaluate the saved answer", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;
    await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });
    answerEvaluator.failNext = true;

    const response = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/answer`,
      payload: {
        userId,
        turnNumber: 1,
        answer: "This answer will be persisted before evaluation.",
      },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: { code: "ANSWER_EVALUATION_FAILED" },
    });
    const persisted = await database.interview.findUniqueOrThrow({
      where: { id: interviewId },
      include: { turns: { include: { evaluation: true } } },
    });
    expect(persisted).toMatchObject({ status: "FAILED", version: 4 });
    expect(persisted.turns[0]).toMatchObject({
      status: "ANSWERED",
      answer: "This answer will be persisted before evaluation.",
      evaluation: null,
    });
  });

  it("rejects an empty answer before changing interview state", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/interviews/not-used/answer",
      payload: { userId, turnNumber: 1, answer: "   " },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "INVALID_REQUEST" },
    });
  });

  it("serializes duplicate answer submissions and persists only one evaluation", async () => {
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
    answerEvaluator.nextAnalysis = {
      correctness: 90,
      completeness: 88,
      depth: 82,
      expression: 86,
      missingPoints: [],
      misconceptions: [],
      expressionIssues: [],
      nextAction: "finish",
    };

    const responses = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/interviews/${interviewId}/answer`,
        payload: { userId, turnNumber: 1, answer: "First duplicate request." },
      }),
      app.inject({
        method: "POST",
        url: `/api/interviews/${interviewId}/answer`,
        payload: { userId, turnNumber: 1, answer: "Second duplicate request." },
      }),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([
      200,
      409,
    ]);
    const persisted = await database.interview.findUniqueOrThrow({
      where: { id: interviewId },
      include: { turns: { include: { evaluation: true } } },
    });
    expect(persisted.status).toBe("COMPLETED");
    expect(persisted.turns).toHaveLength(1);
    expect(persisted.turns[0]?.evaluation).not.toBeNull();
    expect(
      await database.evaluation.count({
        where: { interviewTurn: { interviewId } },
      }),
    ).toBe(1);
  });

  it("marks the interview failed when Pi cannot produce a valid question", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: { userId, direction: "BACKEND_INTERN" },
    });
    const interviewId = created.json().id as string;
    questionGenerator.failNext = true;

    const response = await app.inject({
      method: "POST",
      url: `/api/interviews/${interviewId}/start`,
      payload: { userId },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: { code: "QUESTION_GENERATION_FAILED" },
    });
    const persisted = await database.interview.findUniqueOrThrow({
      where: { id: interviewId },
    });
    expect(persisted).toMatchObject({ status: "FAILED", version: 2 });
    await expect(
      database.interviewTurn.count({ where: { interviewId } }),
    ).resolves.toBe(0);
  });

  it("rejects cross-user sources and job direction mismatches", async () => {
    const otherResume = await profiles.createResume({
      userId: otherUserId,
      title: "Other resume",
      originalFileName: "other.pdf",
    });
    const crossUser = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        resumeId: otherResume.id,
        direction: "BACKEND_INTERN",
      },
    });
    expect(crossUser.statusCode).toBe(404);
    expect(crossUser.json()).toMatchObject({
      error: { code: "RESUME_NOT_FOUND" },
    });

    const mismatched = await app.inject({
      method: "POST",
      url: "/api/interviews",
      payload: {
        userId,
        jobId,
        direction: "FRONTEND_INTERN",
      },
    });
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json()).toMatchObject({
      error: { code: "JOB_DIRECTION_MISMATCH" },
    });
  });
});
