import { z } from "zod";

const boundedText = (label: string, maximum: number) =>
  z.string().trim().min(1, `${label} is required`).max(maximum);

export const KnowledgeGapTypeSchema = z.enum([
  "MISCONCEPTION",
  "MISSING_KNOWLEDGE",
  "INSUFFICIENT_DEPTH",
  "EXPRESSION",
]);

export const KnowledgeGapSeveritySchema = z.enum(["LOW", "MEDIUM", "HIGH"]);

export const KnowledgeGapSubmissionSchema = z.strictObject({
  type: KnowledgeGapTypeSchema,
  title: boundedText("Knowledge gap title", 200),
  summary: boundedText("Knowledge gap summary", 1_000),
  evidence: boundedText("Knowledge gap evidence", 1_000),
  severity: KnowledgeGapSeveritySchema,
  knowledgeNodes: z
    .array(boundedText("Knowledge node", 100))
    .min(1)
    .max(5),
});

export type KnowledgeGapType = z.infer<typeof KnowledgeGapTypeSchema>;
export type KnowledgeGapSeverity = z.infer<typeof KnowledgeGapSeveritySchema>;
export type KnowledgeGapSubmission = z.infer<typeof KnowledgeGapSubmissionSchema>;
