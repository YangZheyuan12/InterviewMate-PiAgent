import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import { InterviewDomainError } from "./interview.errors.js";
import {
  CreateInterviewRequestSchema,
  InterviewIdParamsSchema,
  InterviewListQuerySchema,
  InterviewOwnerSchema,
  SubmitAnswerRequestSchema,
} from "./interview.schemas.js";
import { InterviewService } from "./interview.service.js";
import { safeErrorForLog } from "../../utils/safe-error-log.js";

function sendInterviewError(error: unknown, reply: FastifyReply) {
  if (error instanceof InterviewDomainError) {
    return reply.code(error.statusCode).send({
      error: { code: error.code, message: error.message },
    });
  }
  if (error instanceof ZodError) {
    return reply.code(400).send({
      error: {
        code: "INVALID_REQUEST",
        message: "Request data is invalid",
        issues: error.issues,
      },
    });
  }
  reply.log.error({ error: safeErrorForLog(error) }, "Interview request failed");
  return reply.code(500).send({
    error: { code: "INTERNAL_ERROR", message: "Interview request failed" },
  });
}

export function registerInterviewRoutes(
  app: FastifyInstance,
  service: InterviewService,
): void {
  app.post("/api/interviews", async (request, reply) => {
    try {
      const input = CreateInterviewRequestSchema.parse(request.body);
      return reply.code(201).send(await service.create(input));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.get("/api/interviews", async (request, reply) => {
    try {
      const query = InterviewListQuerySchema.parse(request.query);
      return reply.send(await service.list(query.userId, query.limit));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.get("/api/interviews/:id", async (request, reply) => {
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const { userId } = InterviewOwnerSchema.parse(request.query);
      return reply.send(await service.get(userId, id));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.get("/api/interviews/:id/report", async (request, reply) => {
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const { userId } = InterviewOwnerSchema.parse(request.query);
      return reply.send(await service.report(userId, id));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.post("/api/interviews/:id/start", async (request, reply) => {
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const { userId } = InterviewOwnerSchema.parse(request.body);
      return reply.send(await service.start(userId, id));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.post("/api/interviews/:id/abort", async (request, reply) => {
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const { userId } = InterviewOwnerSchema.parse(request.body);
      return reply.send(await service.abort(userId, id));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.post("/api/interviews/:id/answer", async (request, reply) => {
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const { userId, turnNumber, answer } = SubmitAnswerRequestSchema.parse(
        request.body,
      );
      return reply.send(await service.answer(userId, id, turnNumber, answer));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });

  app.post("/api/interviews/:id/next", async (request, reply) => {
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const { userId } = InterviewOwnerSchema.parse(request.body);
      return reply.send(await service.continue(userId, id));
    } catch (error: unknown) {
      return sendInterviewError(error, reply);
    }
  });
}
