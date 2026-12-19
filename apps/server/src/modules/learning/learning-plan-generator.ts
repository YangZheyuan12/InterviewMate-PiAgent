import {
  createLearningPlanTask,
  LEARNING_PLAN_SYSTEM_PROMPT,
} from "../../agent/prompts/learning-plan-prompt.js";
import type { CreateInterviewMateRuntimeOptions } from "../../agent/runtime/index.js";
import { InterviewMatePiRuntime } from "../../agent/runtime/index.js";
import { createGenerateLearningPlanTool } from "../../agent/tools/index.js";
import {
  GeneratedLearningPlanSchema,
  type GeneratedLearningPlan,
} from "./learning.schemas.js";

export interface LearningPlanContext {
  userId: string;
  interviewId: string;
  durationDays: number;
  gaps: Array<{
    id: string;
    type: string;
    title: string;
    summary: string;
    evidence: string;
    severity: string;
    knowledgeNodes: string[];
  }>;
}
interface LearningPlanRuntime {
  readonly sessionId: string;
  prompt(text: string): Promise<unknown>;
  dispose(): Promise<void>;
}

export type LearningPlanRuntimeFactory = (
  options: CreateInterviewMateRuntimeOptions,
) => Promise<LearningPlanRuntime>;

export interface GeneratedLearningPlanResult {
  plan: GeneratedLearningPlan;
  piSessionId: string;
}

export interface LearningPlanGenerator {
  generate(context: LearningPlanContext): Promise<GeneratedLearningPlanResult>;
}

export class PiLearningPlanGenerator implements LearningPlanGenerator {
  constructor(
    private readonly runtimeFactory: LearningPlanRuntimeFactory = (options) =>
      InterviewMatePiRuntime.create(options),
  ) {}

  async generate(
    context: LearningPlanContext,
  ): Promise<GeneratedLearningPlanResult> {
    let submitted: unknown;
    const tool = createGenerateLearningPlanTool({
      submitPlan(plan) {
        if (submitted !== undefined) {
          throw new Error("generate_learning_plan may only be called once");
        }
        submitted = structuredClone(plan);
      },
    });
    const runtime = await this.runtimeFactory({
      systemPrompt: LEARNING_PLAN_SYSTEM_PROMPT,
      tools: [tool],
    });

    try {
      await runtime.prompt(createLearningPlanTask(context));
      const parsed = GeneratedLearningPlanSchema.safeParse(submitted);
      if (!parsed.success) {
        throw new Error(
          "Pi Agent did not submit a valid structured learning plan",
          { cause: parsed.error },
        );
      }
      return { plan: parsed.data, piSessionId: runtime.sessionId };
    } finally {
      await runtime.dispose();
    }
  }
}
