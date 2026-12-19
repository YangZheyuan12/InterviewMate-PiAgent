import type { Prisma } from "../../generated/prisma/client.js";
import type { InterviewAgentExecutionOptions } from "./agent-execution.js";
import type {
  AnswerEvaluationResult,
  InterviewAnswerEvaluator,
} from "./answer-evaluator.js";
import type { AnswerEvaluationContext } from "./evaluation-context.js";
import { AnswerAnalysisSchema } from "./evaluation.schemas.js";
import { InterviewContextBuilder, type InterviewContext } from "./interview-context.js";
import { InterviewDomainError } from "./interview.errors.js";
import {
  InterviewEventService,
  type AgentOperationName,
} from "./interview-events.js";
import { InterviewRepository } from "./interview.repository.js";
import type {
  GeneratedQuestionResult,
  InterviewQuestionGenerator,
} from "./question-generator.js";
import { QuestionMetadataSchema } from "./question.schemas.js";
import {
  isInterviewStatus,
  transitionInterview,
} from "./interview-state-machine.js";
import { InterviewConfigSchema } from "./interview.schemas.js";
import { resolveAgentOperationTimeoutMs } from "../../agent/runtime/index.js";

type OwnedInterview = NonNullable<
  Awaited<ReturnType<InterviewRepository["findOwnedById"]>>
>;
type OrchestrationTurn = NonNullable<
  Awaited<ReturnType<InterviewRepository["findTurnForOrchestration"]>>
>;

export class InterviewAgentRunAbortedError extends Error {
  constructor() {
    super("The active InterviewMate Agent run was aborted");
    this.name = "InterviewAgentRunAbortedError";
  }
}

export class InterviewAgentRunTimeoutError extends Error {
  constructor(
    public readonly operationName: AgentOperationName,
    public readonly timeoutMs: number,
  ) {
    super(`Interview Agent operation exceeded ${timeoutMs} ms`);
    this.name = "InterviewAgentRunTimeoutError";
  }
}

type AgentOperation<T> = (
  options: InterviewAgentExecutionOptions,
) => Promise<T>;

export class InterviewOrchestrator {
  private readonly activeRuns = new Map<string, AbortController>();

  constructor(
    private readonly repository: InterviewRepository,
    private readonly contextBuilder: InterviewContextBuilder,
    private readonly questionGenerator: InterviewQuestionGenerator,
    private readonly answerEvaluator: InterviewAnswerEvaluator,
    private readonly events: InterviewEventService,
    private readonly operationTimeoutMs = resolveAgentOperationTimeoutMs(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  generateQuestion(context: InterviewContext): Promise<GeneratedQuestionResult> {
    return this.runAgent(context.interview.id, "question_generation", (options) =>
      this.questionGenerator.generate(context, options),
    );
  }

  evaluateAnswer(
    context: AnswerEvaluationContext,
  ): Promise<AnswerEvaluationResult> {
    return this.runAgent(context.interview.id, "answer_evaluation", (options) =>
      this.answerEvaluator.evaluate(context, options),
    );
  }

  abortActive(interviewId: string): boolean {
    const controller = this.activeRuns.get(interviewId);
    if (controller === undefined) {
      return false;
    }
    controller.abort();
    return true;
  }

  async advance(userId: string, interviewId: string) {
    let interview = await this.requireOwned(userId, interviewId);
    if (interview.status !== "EVALUATING" && interview.status !== "FOLLOW_UP") {
      throw new InterviewDomainError(
        "INTERVIEW_NOT_READY_TO_ADVANCE",
        `Interview cannot advance while it is ${interview.status}`,
        409,
      );
    }

    const currentTurn = await this.repository.findTurnForOrchestration(
      interview.id,
      interview.currentTurnNumber,
    );
    if (currentTurn?.evaluation === null || currentTurn?.evaluation === undefined) {
      throw new InterviewDomainError(
        "EVALUATION_NOT_FOUND",
        "The current turn has no evaluation to orchestrate",
        409,
      );
    }
    const analysisResult = AnswerAnalysisSchema.safeParse({
      correctness: currentTurn.evaluation.correctness,
      completeness: currentTurn.evaluation.completeness,
      depth: currentTurn.evaluation.depth,
      expression: currentTurn.evaluation.expression,
      missingPoints: currentTurn.evaluation.missingPoints,
      misconceptions: currentTurn.evaluation.misconceptions,
      expressionIssues: currentTurn.evaluation.expressionIssues ?? [],
      nextAction: currentTurn.evaluation.nextAction,
      ...(currentTurn.evaluation.nextQuestion === null
        ? {}
        : { nextQuestion: currentTurn.evaluation.nextQuestion }),
    });
    if (!analysisResult.success) {
      throw new InterviewDomainError(
        "INVALID_STORED_EVALUATION",
        "The current evaluation cannot be used for orchestration",
        409,
      );
    }
    const analysis = analysisResult.data;

    if (interview.status === "FOLLOW_UP") {
      return this.saveFollowUp(
        userId,
        interview,
        currentTurn,
        analysis.nextQuestion,
        analysis.missingPoints,
      );
    }

    const configResult = InterviewConfigSchema.safeParse(interview.config ?? {});
    if (!configResult.success) {
      throw new InterviewDomainError(
        "INVALID_INTERVIEW_CONFIG",
        "Interview configuration is invalid",
        409,
      );
    }
    const config = configResult.data;
    const expired =
      interview.startedAt !== null &&
      this.now().getTime() >=
        interview.startedAt.getTime() + config.durationMinutes * 60_000;
    if (expired || analysis.nextAction === "finish") {
      return this.complete(userId, interview);
    }

    const consecutiveFollowUps = this.countConsecutiveFollowUps(interview.turns);
    if (
      (analysis.nextAction === "deepen" || analysis.nextAction === "clarify") &&
      consecutiveFollowUps < config.maxFollowUpsPerQuestion
    ) {
      const followUpStatus = transitionInterview("EVALUATING", "REQUEST_FOLLOW_UP");
      const prepared = await this.repository.transition({
        id: interview.id,
        userId,
        expectedStatus: "EVALUATING",
        expectedVersion: interview.version,
        nextStatus: followUpStatus,
        occurredAt: this.now(),
      });
      if (!prepared) {
        throw this.conflict();
      }
      interview = await this.requireOwned(userId, interviewId);
      return this.saveFollowUp(
        userId,
        interview,
        currentTurn,
        analysis.nextQuestion,
        analysis.missingPoints,
      );
    }

    const primaryQuestionCount = interview.turns.filter(
      (turn) => turn.questionType !== "FOLLOW_UP",
    ).length;
    if (primaryQuestionCount >= config.maxQuestions) {
      return this.complete(userId, interview);
    }

    const context = await this.contextBuilder.build(userId, interviewId);
    let generated: GeneratedQuestionResult;
    try {
      generated = await this.generateQuestion(context);
    } catch (error: unknown) {
      if (
        error instanceof InterviewAgentRunAbortedError ||
        error instanceof InterviewAgentRunTimeoutError
      ) {
        throw error;
      }
      throw new InterviewDomainError(
        "NEXT_QUESTION_GENERATION_FAILED",
        "Pi Agent could not generate the next interview question; retry /next",
        502,
      );
    }
    this.assertQuestionIsNew(context, generated.question.question);

    const nextStatus = transitionInterview("EVALUATING", "ASK_NEXT");
    const saved = await this.repository.saveNextTurn({
      id: interview.id,
      userId,
      expectedStatus: "EVALUATING",
      expectedVersion: interview.version,
      expectedCurrentTurnNumber: interview.currentTurnNumber,
      question: {
        text: generated.question.question,
        type: generated.question.questionType,
        knowledgeArea: generated.question.topic,
        metadata: {
          difficulty: generated.question.difficulty,
          evidence: generated.question.evidence,
          expectedKeyPoints: generated.question.expectedKeyPoints,
          piSessionId: generated.piSessionId,
          kind: "PRIMARY",
        },
      },
      piSessionId: generated.piSessionId,
      occurredAt: this.now(),
    });
    if (!saved || nextStatus !== "WAITING_ANSWER") {
      throw this.conflict();
    }
    return this.requireOwned(userId, interviewId);
  }

  private async saveFollowUp(
    userId: string,
    interview: OwnedInterview,
    currentTurn: OrchestrationTurn,
    nextQuestion: string | undefined,
    missingPoints: string[],
  ) {
    if (interview.status !== "FOLLOW_UP" || nextQuestion === undefined) {
      throw new InterviewDomainError(
        "FOLLOW_UP_NOT_AVAILABLE",
        "The current evaluation does not contain a valid follow-up question",
        409,
      );
    }
    const metadataResult = QuestionMetadataSchema.safeParse(currentTurn.metadata);
    if (!metadataResult.success) {
      throw new InterviewDomainError(
        "QUESTION_RUBRIC_UNAVAILABLE",
        "The current question has no valid private rubric",
        409,
      );
    }
    const followUpDepth = this.countConsecutiveFollowUps(interview.turns) + 1;
    const expectedKeyPoints =
      missingPoints.length > 0
        ? missingPoints
        : metadataResult.data.expectedKeyPoints;
    const metadata: Prisma.InputJsonValue = {
      difficulty: metadataResult.data.difficulty,
      evidence: `Adaptive follow-up based on evaluation of turn ${currentTurn.turnNumber}`,
      expectedKeyPoints,
      piSessionId: metadataResult.data.piSessionId,
      kind: "FOLLOW_UP",
      parentTurnId: currentTurn.id,
      followUpDepth,
    };
    const saved = await this.repository.saveNextTurn({
      id: interview.id,
      userId,
      expectedStatus: "FOLLOW_UP",
      expectedVersion: interview.version,
      expectedCurrentTurnNumber: interview.currentTurnNumber,
      question: {
        text: nextQuestion,
        type: "FOLLOW_UP",
        knowledgeArea: currentTurn.knowledgeArea ?? "Adaptive follow-up",
        metadata,
      },
      occurredAt: this.now(),
    });
    if (!saved) {
      throw this.conflict();
    }
    return this.requireOwned(userId, interview.id);
  }

  private async complete(
    userId: string,
    interview: OwnedInterview,
  ) {
    if (!isInterviewStatus(interview.status)) {
      throw new InterviewDomainError(
        "INVALID_INTERVIEW_STATUS",
        `Stored interview status ${interview.status} is invalid`,
        500,
      );
    }
    const nextStatus = transitionInterview(interview.status, "COMPLETE");
    const completed = await this.repository.transition({
      id: interview.id,
      userId,
      expectedStatus: interview.status,
      expectedVersion: interview.version,
      nextStatus,
      occurredAt: this.now(),
    });
    if (!completed) {
      throw this.conflict();
    }
    return this.requireOwned(userId, interview.id);
  }

  private countConsecutiveFollowUps(
    turns: readonly { questionType: string | null }[],
  ): number {
    let count = 0;
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      if (turns[index]?.questionType !== "FOLLOW_UP") {
        break;
      }
      count += 1;
    }
    return count;
  }

  private assertQuestionIsNew(
    context: InterviewContext,
    question: string,
  ): void {
    const normalized = question.trim().toLocaleLowerCase("en-US");
    if (
      context.history.some(
        (item) => item.question.trim().toLocaleLowerCase("en-US") === normalized,
      )
    ) {
      throw new InterviewDomainError(
        "DUPLICATE_QUESTION",
        "Pi Agent generated a question already used in this interview; retry /next",
        502,
      );
    }
  }

  private async runAgent<T>(
    interviewId: string,
    operationName: AgentOperationName,
    operation: AgentOperation<T>,
  ): Promise<T> {
    if (this.activeRuns.has(interviewId)) {
      throw new InterviewDomainError(
        "AGENT_RUN_IN_PROGRESS",
        "An Agent operation is already running for this interview",
        409,
      );
    }
    const controller = new AbortController();
    this.activeRuns.set(interviewId, controller);
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort(
        new InterviewAgentRunTimeoutError(operationName, this.operationTimeoutMs),
      );
    }, this.operationTimeoutMs);
    timeout.unref();
    try {
      const result = await operation({
        signal: controller.signal,
        onAgentEvent: (event) =>
          this.events.publishAgentProgress(interviewId, operationName, event),
      });
      if (timedOut) {
        throw new InterviewAgentRunTimeoutError(
          operationName,
          this.operationTimeoutMs,
        );
      }
      return result;
    } catch (error: unknown) {
      if (timedOut) {
        throw new InterviewAgentRunTimeoutError(
          operationName,
          this.operationTimeoutMs,
        );
      }
      if (controller.signal.aborted) {
        throw new InterviewAgentRunAbortedError();
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      if (this.activeRuns.get(interviewId) === controller) {
        this.activeRuns.delete(interviewId);
      }
    }
  }

  private async requireOwned(userId: string, interviewId: string) {
    const interview = await this.repository.findOwnedById(userId, interviewId);
    if (!interview) {
      throw new InterviewDomainError(
        "INTERVIEW_NOT_FOUND",
        "Interview was not found for this candidate",
        404,
      );
    }
    return interview;
  }

  private conflict(): InterviewDomainError {
    return new InterviewDomainError(
      "INTERVIEW_CONFLICT",
      "Interview changed while orchestration was in progress",
      409,
    );
  }
}
