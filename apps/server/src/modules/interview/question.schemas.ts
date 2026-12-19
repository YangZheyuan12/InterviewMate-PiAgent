import { z } from "zod";

const boundedText = (label: string, maximum: number) =>
  z.string().trim().min(1, `${label} is required`).max(maximum);

export const QuestionTypeSchema = z.enum([
  "FUNDAMENTAL",
  "PROJECT_DEEP_DIVE",
  "SCENARIO",
  "SYSTEM_DESIGN",
]);

export const QuestionDifficultySchema = z.enum([
  "BASIC",
  "INTERMEDIATE",
  "ADVANCED",
]);

export const GeneratedQuestionSchema = z.strictObject({
  question: boundedText("Question", 2_000),
  topic: boundedText("Question topic", 100),
  questionType: QuestionTypeSchema,
  difficulty: QuestionDifficultySchema,
  evidence: boundedText("Question evidence", 1_000),
  expectedKeyPoints: z
    .array(boundedText("Expected key point", 500))
    .min(1)
    .max(10),
});

export const QuestionMetadataSchema = z.strictObject({
  difficulty: QuestionDifficultySchema,
  evidence: boundedText("Question evidence", 1_000),
  expectedKeyPoints: z
    .array(boundedText("Expected key point", 500))
    .min(1)
    .max(10),
  piSessionId: boundedText("Pi session ID", 256),
  kind: z.enum(["PRIMARY", "FOLLOW_UP"]).optional(),
  parentTurnId: boundedText("Parent turn ID", 128).optional(),
  followUpDepth: z.number().int().min(1).max(20).optional(),
});

export type GeneratedQuestion = z.infer<typeof GeneratedQuestionSchema>;
export type QuestionMetadata = z.infer<typeof QuestionMetadataSchema>;
