import type { CreateInterviewMateRuntimeOptions } from "../../agent/runtime/index.js";
import type { InterviewMateAgentEvent } from "../../agent/runtime/index.js";
import { InterviewMatePiRuntime } from "../../agent/runtime/index.js";
import {
  createQuestionGenerationTask,
  QUESTION_GENERATION_SYSTEM_PROMPT,
} from "../../agent/prompts/question-generation-prompt.js";
import {
  createQuestionGenerationTools,
  createSearchKnowledgeTool,
  type CreateSearchKnowledgeToolOptions,
} from "../../agent/tools/index.js";
import type { InterviewContext } from "./interview-context.js";
import {
  forwardAbortSignal,
  type InterviewAgentExecutionOptions,
} from "./agent-execution.js";
import {
  GeneratedQuestionSchema,
  type GeneratedQuestion,
} from "./question.schemas.js";

interface QuestionRuntime {
  readonly sessionId: string;
  prompt(text: string): Promise<unknown>;
  abort(): Promise<void>;
  dispose(): Promise<void>;
  subscribe(listener: (event: InterviewMateAgentEvent) => void): () => void;
}

export type QuestionRuntimeFactory = (
  options: CreateInterviewMateRuntimeOptions,
) => Promise<QuestionRuntime>;

export interface GeneratedQuestionResult {
  question: GeneratedQuestion;
  piSessionId: string;
}

export interface InterviewQuestionGenerator {
  generate(
    context: InterviewContext,
    options?: InterviewAgentExecutionOptions,
  ): Promise<GeneratedQuestionResult>;
}

export class PiInterviewQuestionGenerator implements InterviewQuestionGenerator {
  constructor(
    private readonly runtimeFactory: QuestionRuntimeFactory = (options) =>
      InterviewMatePiRuntime.create(options),
    private readonly searchKnowledge?: CreateSearchKnowledgeToolOptions["search"],
  ) {}

  async generate(
    context: InterviewContext,
    options: InterviewAgentExecutionOptions = {},
  ): Promise<GeneratedQuestionResult> {
    let submitted: unknown;
    const tools = createQuestionGenerationTools({
      context,
      submitQuestion(question) {
        if (submitted !== undefined) {
          throw new Error("generate_question may only be called once");
        }
        submitted = structuredClone(question);
      },
    });
    const knowledgeTool = this.searchKnowledge
      ? createSearchKnowledgeTool({
          userId: context.candidate.user.id,
          search: this.searchKnowledge,
        })
      : undefined;
    const runtime = await this.runtimeFactory({
      systemPrompt: QUESTION_GENERATION_SYSTEM_PROMPT,
      tools: knowledgeTool ? [...tools, knowledgeTool] : tools,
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
        throw new Error("Question generation was aborted");
      }
      await runtime.prompt(createQuestionGenerationTask(context));
      const parsed = GeneratedQuestionSchema.safeParse(submitted);
      if (!parsed.success) {
        throw new Error(
          "Pi Agent did not submit a valid structured interview question",
          { cause: parsed.error },
        );
      }
      return { question: parsed.data, piSessionId: runtime.sessionId };
    } finally {
      stopForwardingEvents();
      stopForwardingAbort();
      await runtime.dispose();
    }
  }
}
