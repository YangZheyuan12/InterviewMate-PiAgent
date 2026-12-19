import { z } from "zod";

const boundedText = (label: string, maximum: number) =>
  z.string().trim().min(1, `${label} is required`).max(maximum);

const score = z.number().min(0).max(100);

export const EvaluationNextActionSchema = z.enum([
  "deepen",
  "clarify",
  "advance",
  "finish",
]);

export const AnswerAnalysisSchema = z
  .strictObject({
    correctness: score,
    completeness: score,
    depth: score,
    expression: score,
    missingPoints: z.array(boundedText("Missing point", 500)).max(30),
    misconceptions: z.array(boundedText("Misconception", 500)).max(30),
    expressionIssues: z.array(boundedText("Expression issue", 500)).max(30),
    nextAction: EvaluationNextActionSchema,
    nextQuestion: boundedText("Next question", 2_000).optional(),
  })
  .superRefine((analysis, context) => {
    if (
      (analysis.nextAction === "deepen" ||
        analysis.nextAction === "clarify") &&
      analysis.nextQuestion === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["nextQuestion"],
        message: `${analysis.nextAction} requires a next question`,
      });
    }

    if (
      (analysis.nextAction === "advance" ||
        analysis.nextAction === "finish") &&
      (analysis.correctness < 60 || analysis.completeness < 60)
    ) {
      context.addIssue({
        code: "custom",
        path: ["nextAction"],
        message:
          "advance and finish require correctness and completeness of at least 60",
      });
    }

    const average =
      (analysis.correctness +
        analysis.completeness +
        analysis.depth +
        analysis.expression) /
      4;
    if (analysis.nextAction === "finish" && average < 75) {
      context.addIssue({
        code: "custom",
        path: ["nextAction"],
        message: "finish requires an average score of at least 75",
      });
    }
  });

export type AnswerAnalysis = z.infer<typeof AnswerAnalysisSchema>;
