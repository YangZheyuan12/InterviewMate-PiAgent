import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { GeneratedLearningPlan } from "../../modules/learning/index.js";

const resourceParameters = Type.Object(
  {
    title: Type.String({ minLength: 1, maxLength: 200 }),
    url: Type.Optional(Type.String({ format: "uri", maxLength: 2_000 })),
  },
  { additionalProperties: false },
);

const learningPlanParameters = Type.Object(
  {
    title: Type.String({ minLength: 1, maxLength: 200 }),
    summary: Type.String({ minLength: 1, maxLength: 2_000 }),
    tasks: Type.Array(
      Type.Object(
        {
          dayNumber: Type.Integer({ minimum: 1, maximum: 30 }),
          priority: Type.Union([
            Type.Literal("HIGH"),
            Type.Literal("MEDIUM"),
            Type.Literal("LOW"),
          ]),
          title: Type.String({ minLength: 1, maxLength: 200 }),
          description: Type.String({ minLength: 1, maxLength: 2_000 }),
          estimatedMinutes: Type.Integer({ minimum: 10, maximum: 240 }),
          knowledgeNode: Type.String({ minLength: 1, maxLength: 100 }),
          sourceGapIds: Type.Array(Type.String({ minLength: 1 }), {
            minItems: 1,
            maxItems: 10,
          }),
          resources: Type.Array(resourceParameters, { maxItems: 5 }),
          retestQuestion: Type.String({ minLength: 1, maxLength: 2_000 }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 50 },
    ),
  },
  { additionalProperties: false },
);

export interface CreateGenerateLearningPlanToolOptions {
  submitPlan(plan: GeneratedLearningPlan): void;
}
export function createGenerateLearningPlanTool(
  options: CreateGenerateLearningPlanToolOptions,
) {
  return defineTool({
    name: "generate_learning_plan",
    label: "Generate Learning Plan",
    description:
      "Submit one final structured daily learning plan that covers the supplied knowledge-gap IDs, prioritizes severe gaps, and includes a retest question for every task. This must be the final tool call.",
    promptSnippet: "Submit the final structured personalized learning plan",
    promptGuidelines: [
      "Use only sourceGapIds supplied by the backend and cover every supplied gap.",
      "Call generate_learning_plan exactly once as the final action.",
    ],
    parameters: learningPlanParameters,
    executionMode: "sequential",
    async execute(_toolCallId, parameters, signal) {
      if (signal?.aborted) {
        throw new Error("Learning-plan generation was aborted");
      }
      options.submitPlan(parameters);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              accepted: true,
              taskCount: parameters.tasks.length,
            }),
          },
        ],
        details: { accepted: true, plan: parameters },
        terminate: true,
      };
    },
  });
}
