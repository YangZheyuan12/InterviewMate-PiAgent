import { z } from "zod";

const identifier = z.string().trim().min(1).max(128);

export const StudyPlanStatusSchema = z.enum(["ACTIVE", "COMPLETED"]);
export const StudyTaskStatusSchema = z.enum([
  "TODO",
  "IN_PROGRESS",
  "COMPLETED",
]);
export const StudyTaskPrioritySchema = z.enum(["HIGH", "MEDIUM", "LOW"]);

export const LearningResourceSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  url: z.string().url().max(2_000).optional(),
});

export const GeneratedStudyTaskSchema = z.strictObject({
  dayNumber: z.number().int().min(1).max(30),
  priority: StudyTaskPrioritySchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(2_000),
  estimatedMinutes: z.number().int().min(10).max(240),
  knowledgeNode: z.string().trim().min(1).max(100),
  sourceGapIds: z.array(identifier).min(1).max(10),
  resources: z.array(LearningResourceSchema).max(5),
  retestQuestion: z.string().trim().min(1).max(2_000),
});

export const GeneratedLearningPlanSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(2_000),
  tasks: z.array(GeneratedStudyTaskSchema).min(1).max(50),
});

export const CreateStudyPlanSchema = z.strictObject({
  userId: identifier,
  interviewId: identifier,
  durationDays: z.number().int().min(1).max(30).default(7),
});

export const StudyPlanListQuerySchema = z.strictObject({
  userId: identifier,
});

export const StudyPlanDetailQuerySchema = StudyPlanListQuerySchema;

export const StudyPlanParamsSchema = z.strictObject({ id: identifier });
export const StudyTaskParamsSchema = z.strictObject({
  planId: identifier,
  taskId: identifier,
});

export const UpdateStudyTaskSchema = z
  .strictObject({
    userId: identifier,
    status: StudyTaskStatusSchema,
    retestScore: z.number().min(0).max(100).optional(),
  })
  .superRefine((value, context) => {
    if (value.retestScore !== undefined && value.status !== "COMPLETED") {
      context.addIssue({
        code: "custom",
        path: ["retestScore"],
        message: "retestScore is only accepted when completing a task",
      });
    }
  });

export type GeneratedLearningPlan = z.infer<
  typeof GeneratedLearningPlanSchema
>;
export type GeneratedStudyTask = z.infer<typeof GeneratedStudyTaskSchema>;
export type StudyTaskStatus = z.infer<typeof StudyTaskStatusSchema>;
export type CreateStudyPlanInput = z.infer<typeof CreateStudyPlanSchema>;
export type UpdateStudyTaskInput = z.infer<typeof UpdateStudyTaskSchema>;
