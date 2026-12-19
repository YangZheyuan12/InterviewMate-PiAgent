import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import { LearningDomainError } from "./learning.errors.js";
import {
  CreateStudyPlanSchema,
  StudyPlanDetailQuerySchema,
  StudyPlanListQuerySchema,
  StudyPlanParamsSchema,
  StudyTaskParamsSchema,
  UpdateStudyTaskSchema,
} from "./learning.schemas.js";
import { LearningService } from "./learning.service.js";
import { safeErrorForLog } from "../../utils/safe-error-log.js";

function sendLearningError(error: unknown, reply: FastifyReply) {
  if (error instanceof LearningDomainError) {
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
  reply.log.error({ error: safeErrorForLog(error) }, "Learning request failed");
  return reply.code(500).send({
    error: { code: "INTERNAL_ERROR", message: "Learning request failed" },
  });
}

export function registerLearningRoutes(
  app: FastifyInstance,
  service: LearningService,
): void {
  app.post("/api/study-plans", async (request, reply) => {
    try {
      const input = CreateStudyPlanSchema.parse(request.body);
      return reply.code(201).send(await service.create(input));
    } catch (error: unknown) {
      return sendLearningError(error, reply);
    }
  });

  app.get("/api/study-plans", async (request, reply) => {
    try {
      const query = StudyPlanListQuerySchema.parse(request.query);
      return reply.send(await service.list(query.userId));
    } catch (error: unknown) {
      return sendLearningError(error, reply);
    }
  });

  app.get<{ Params: { id: string } }>(
    "/api/study-plans/:id",
    async (request, reply) => {
      try {
        const query = StudyPlanDetailQuerySchema.parse(request.query);
        const { id } = StudyPlanParamsSchema.parse(request.params);
        return reply.send(await service.get(query.userId, id));
      } catch (error: unknown) {
        return sendLearningError(error, reply);
      }
    },
  );

  app.patch<{ Params: { planId: string; taskId: string } }>(
    "/api/study-plans/:planId/tasks/:taskId",
    async (request, reply) => {
      try {
        const input = UpdateStudyTaskSchema.parse(request.body);
        const { planId, taskId } = StudyTaskParamsSchema.parse(request.params);
        return reply.send(
          await service.updateTask(
            input.userId,
            planId,
            taskId,
            input,
          ),
        );
      } catch (error: unknown) {
        return sendLearningError(error, reply);
      }
    },
  );
}
