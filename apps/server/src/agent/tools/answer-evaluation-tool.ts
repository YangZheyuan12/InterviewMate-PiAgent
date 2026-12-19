import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { AnswerAnalysis } from "../../modules/interview/evaluation.schemas.js";

const evaluationParameters = Type.Object(
  {
    correctness: Type.Number({ minimum: 0, maximum: 100 }),
    completeness: Type.Number({ minimum: 0, maximum: 100 }),
    depth: Type.Number({ minimum: 0, maximum: 100 }),
    expression: Type.Number({ minimum: 0, maximum: 100 }),
    missingPoints: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), {
      maxItems: 30,
    }),
    misconceptions: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), {
      maxItems: 30,
    }),
    expressionIssues: Type.Array(
      Type.String({ minLength: 1, maxLength: 500 }),
      { maxItems: 30 },
    ),
    nextAction: Type.Union([
      Type.Literal("deepen"),
      Type.Literal("clarify"),
      Type.Literal("advance"),
      Type.Literal("finish"),
    ]),
    nextQuestion: Type.Optional(Type.String({ minLength: 1, maxLength: 2_000 })),
  },
  { additionalProperties: false },
);

export interface CreateAnswerEvaluationToolOptions {
  submitEvaluation(analysis: AnswerAnalysis): void;
}

export function createAnswerEvaluationTool(
  options: CreateAnswerEvaluationToolOptions,
) {
  return defineTool({
    name: "evaluate_answer",
    label: "Evaluate Candidate Answer",
    description:
      "Submit the final structured four-dimension evaluation for the current candidate answer. This must be the final tool call.",
    promptSnippet: "Submit the final structured answer evaluation",
    promptGuidelines: ["Call evaluate_answer exactly once for the current answer."],
    parameters: evaluationParameters,
    executionMode: "sequential",
    async execute(_toolCallId, parameters, signal) {
      if (signal?.aborted) {
        throw new Error("Answer evaluation was aborted");
      }
      options.submitEvaluation(parameters);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              accepted: true,
              nextAction: parameters.nextAction,
            }),
          },
        ],
        details: { accepted: true, analysis: parameters },
        terminate: true,
      };
    },
  });
}
