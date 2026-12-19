import {
  createAnswerEvaluationTask,
  ANSWER_EVALUATION_SYSTEM_PROMPT,
} from "../../agent/prompts/answer-evaluation-prompt.js";
import type { CreateInterviewMateRuntimeOptions } from "../../agent/runtime/index.js";
import type { InterviewMateAgentEvent } from "../../agent/runtime/index.js";
import { InterviewMatePiRuntime } from "../../agent/runtime/index.js";
import {
  createAnswerEvaluationTool,
  createRecordKnowledgeGapTool,
  createSearchKnowledgeTool,
  type CreateSearchKnowledgeToolOptions,
} from "../../agent/tools/index.js";
import type { AnswerEvaluationContext } from "./evaluation-context.js";
import {
  KnowledgeGapSubmissionSchema,
  type KnowledgeGapSubmission,
} from "../knowledge/index.js";
import {
  forwardAbortSignal,
  type InterviewAgentExecutionOptions,
} from "./agent-execution.js";
import {
  AnswerAnalysisSchema,
  type AnswerAnalysis,
} from "./evaluation.schemas.js";

interface EvaluationRuntime {
  readonly sessionId: string;
  prompt(text: string): Promise<unknown>;
  abort(): Promise<void>;
  dispose(): Promise<void>;
  subscribe(listener: (event: InterviewMateAgentEvent) => void): () => void;
}

export type EvaluationRuntimeFactory = (
  options: CreateInterviewMateRuntimeOptions,
) => Promise<EvaluationRuntime>;

export interface AnswerEvaluationResult {
  analysis: AnswerAnalysis;
  piSessionId: string;
  knowledgeGaps?: KnowledgeGapSubmission[];
}

export interface InterviewAnswerEvaluator {
  evaluate(
    context: AnswerEvaluationContext,
    options?: InterviewAgentExecutionOptions,
  ): Promise<AnswerEvaluationResult>;
}

export class PiInterviewAnswerEvaluator implements InterviewAnswerEvaluator {
  constructor(
    private readonly runtimeFactory: EvaluationRuntimeFactory = (options) =>
      InterviewMatePiRuntime.create(options),
    private readonly searchKnowledge?: CreateSearchKnowledgeToolOptions["search"],
  ) {}

  async evaluate(
    context: AnswerEvaluationContext,
    options: InterviewAgentExecutionOptions = {},
  ): Promise<AnswerEvaluationResult> {
    let submitted: unknown;
    const knowledgeGaps: KnowledgeGapSubmission[] = [];
    const gapTool = createRecordKnowledgeGapTool({
      submitGap(gap) {
        if (knowledgeGaps.length >= 50) {
          throw new Error("A single answer cannot record more than 50 knowledge gaps");
        }
        knowledgeGaps.push(KnowledgeGapSubmissionSchema.parse(gap));
      },
    });
    const tool = createAnswerEvaluationTool({
      submitEvaluation(analysis) {
        if (submitted !== undefined) {
          throw new Error("evaluate_answer may only be called once");
        }
        submitted = structuredClone(analysis);
      },
    });
    const knowledgeTool = this.searchKnowledge
      ? createSearchKnowledgeTool({
          userId: context.interview.userId,
          search: this.searchKnowledge,
        })
      : undefined;
    const runtime = await this.runtimeFactory({
      systemPrompt: ANSWER_EVALUATION_SYSTEM_PROMPT,
      tools: knowledgeTool ? [knowledgeTool, gapTool, tool] : [gapTool, tool],
    });
    const stopForwardingAbort = forwardAbortSignal(
      options.signal,
      () => runtime.abort(),
    );
    const stopForwardingEvents = options.onAgentEvent
      ? runtime.subscribe(options.onAgentEvent)
      : () => undefined;

    try {
      if (options.signal?.aborted) {
        throw new Error("Answer evaluation was aborted");
      }
      await runtime.prompt(createAnswerEvaluationTask(context));
      const parsed = AnswerAnalysisSchema.safeParse(submitted);
      if (!parsed.success) {
        throw new Error(
          "Pi Agent did not submit a valid structured answer evaluation",
          { cause: parsed.error },
        );
      }
      return {
        analysis: parsed.data,
        piSessionId: runtime.sessionId,
        knowledgeGaps,
      };
    } finally {
      stopForwardingEvents();
      stopForwardingAbort();
      await runtime.dispose();
    }
  }
}
