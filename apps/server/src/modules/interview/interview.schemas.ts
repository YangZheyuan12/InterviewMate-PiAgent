import { z } from "zod";
import { JobDirectionSchema } from "../profile/profile.schemas.js";

const identifier = z.string().trim().min(1).max(128);

export const InterviewModeSchema = z.enum([
  "COMPREHENSIVE",
  "FUNDAMENTALS",
  "PROJECT_DEEP_DIVE",
]);

export const InterviewConfigSchema = z.strictObject({
  maxQuestions: z.number().int().min(1).max(50).default(10),
  maxFollowUpsPerQuestion: z.number().int().min(0).max(5).default(2),
  durationMinutes: z.number().int().min(5).max(180).default(45),
  knowledgeAreas: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
});

export const CreateInterviewRequestSchema = z.strictObject({
  userId: identifier,
  resumeId: identifier.optional(),
  jobId: identifier.optional(),
  title: z.string().trim().min(1).max(200).optional(),
  direction: JobDirectionSchema,
  mode: InterviewModeSchema.default("COMPREHENSIVE"),
  config: InterviewConfigSchema.optional(),
});

export const InterviewIdParamsSchema = z.strictObject({ id: identifier });
export const InterviewOwnerSchema = z.strictObject({ userId: identifier });
export const InterviewListQuerySchema = z.strictObject({
  userId: identifier,
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export const InterviewEventQuerySchema = z.strictObject({
  userId: identifier,
  lastEventId: z.coerce.number().int().min(0).optional(),
});

export const SubmitAnswerRequestSchema = z.strictObject({
  userId: identifier,
  turnNumber: z.number().int().min(1),
  answer: z.string().trim().min(1, "Answer is required").max(20_000),
});

export type CreateInterviewRequest = z.infer<
  typeof CreateInterviewRequestSchema
>;
export type InterviewOwner = z.infer<typeof InterviewOwnerSchema>;
export type InterviewListQuery = z.infer<typeof InterviewListQuerySchema>;
export type SubmitAnswerRequest = z.infer<typeof SubmitAnswerRequestSchema>;
