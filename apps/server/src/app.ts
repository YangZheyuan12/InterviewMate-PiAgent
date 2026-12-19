import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import type { HealthResponse } from "@interview-mate/shared";
import {
  disconnectDatabase,
  getDatabaseClient,
  type PrismaClient,
} from "./infrastructure/database/index.js";
import {
  CandidateProfileService,
  PiProfileDocumentAnalyzer,
  ProfileIngestionService,
  ProfileRepository,
  ResumeFileStorage,
  registerProfileRoutes,
  type ProfileDocumentAnalyzer,
} from "./modules/profile/index.js";
import {
  InterviewLockManager,
  AnswerEvaluationContextBuilder,
  InterviewContextBuilder,
  InterviewEventRepository,
  InterviewEventService,
  InterviewOrchestrator,
  InterviewRepository,
  InterviewReportRepository,
  InterviewReportService,
  InterviewService,
  PiInterviewAnswerEvaluator,
  PiInterviewQuestionGenerator,
  registerInterviewRoutes,
  registerInterviewEventRoutes,
  type InterviewAnswerEvaluator,
  type InterviewQuestionGenerator,
} from "./modules/interview/index.js";
import { resolveAgentOperationTimeoutMs } from "./agent/runtime/index.js";
import {
  KnowledgeRepository,
  KnowledgeService,
  registerKnowledgeRoutes,
} from "./modules/knowledge/index.js";
import {
  LearningRepository,
  LearningService,
  PiLearningPlanGenerator,
  registerLearningRoutes,
  type LearningPlanGenerator,
} from "./modules/learning/index.js";

export interface AppOptions {
  logger?: FastifyServerOptions["logger"];
  database?: PrismaClient;
  profileAnalyzer?: ProfileDocumentAnalyzer;
  resumeUploadRoot?: string;
  questionGenerator?: InterviewQuestionGenerator;
  answerEvaluator?: InterviewAnswerEvaluator;
  learningPlanGenerator?: LearningPlanGenerator;
  agentOperationTimeoutMs?: number;
}

export function createApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 1024 * 1024,
  });
  const ownsDatabase = options.database === undefined;
  const database = options.database ?? getDatabaseClient();
  const analyzer = options.profileAnalyzer ?? new PiProfileDocumentAnalyzer();
  const fileStorage =
    options.resumeUploadRoot === undefined
      ? new ResumeFileStorage(process.env["RESUME_UPLOAD_DIR"])
      : new ResumeFileStorage(options.resumeUploadRoot);
  const profileRepository = new ProfileRepository(database);
  const profileService = new ProfileIngestionService(
    profileRepository,
    analyzer,
    fileStorage,
  );
  const candidateProfileService = new CandidateProfileService(
    profileRepository,
    analyzer,
  );
  const interviewRepository = new InterviewRepository(database);
  const interviewEvents = new InterviewEventService(
    new InterviewEventRepository(database),
  );
  const interviewReports = new InterviewReportService(
    new InterviewReportRepository(database),
  );
  const interviewContextBuilder = new InterviewContextBuilder(
    interviewRepository,
    candidateProfileService,
  );
  const evaluationContextBuilder = new AnswerEvaluationContextBuilder(
    interviewRepository,
  );
  const knowledgeService = new KnowledgeService(
    new KnowledgeRepository(database),
  );
  const learningService = new LearningService(
    new LearningRepository(database),
    options.learningPlanGenerator ?? new PiLearningPlanGenerator(),
  );
  const searchKnowledge = (
    userId: string,
    query: string,
    limit: number,
  ) => knowledgeService.search(userId, query, limit);
  const interviewOrchestrator = new InterviewOrchestrator(
    interviewRepository,
    interviewContextBuilder,
    options.questionGenerator ?? new PiInterviewQuestionGenerator(undefined, searchKnowledge),
    options.answerEvaluator ?? new PiInterviewAnswerEvaluator(undefined, searchKnowledge),
    interviewEvents,
    resolveAgentOperationTimeoutMs(options.agentOperationTimeoutMs),
  );
  const interviewService = new InterviewService(
    interviewRepository,
    new InterviewLockManager(),
    interviewContextBuilder,
    evaluationContextBuilder,
    interviewOrchestrator,
    interviewEvents,
    interviewReports,
  );

  app.get<{ Reply: HealthResponse }>("/api/health", async () => ({
    status: "ok",
    service: "interview-mate-server",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  }));

  app.addHook("onSend", async (request, reply, payload) => {
    if (request.url.startsWith("/api/")) {
      reply.headers({
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
        "permissions-policy": "camera=(), microphone=(), geolocation=()",
      });
    }
    return payload;
  });

  registerProfileRoutes(app, profileService, candidateProfileService);
  registerInterviewRoutes(app, interviewService);
  registerInterviewEventRoutes(app, interviewEvents);
  registerKnowledgeRoutes(app, knowledgeService);
  registerLearningRoutes(app, learningService);

  if (ownsDatabase) {
    app.addHook("onClose", async () => {
      await disconnectDatabase();
    });
  }

  return app;
}
