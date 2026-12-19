import type { Prisma } from "../../generated/prisma/client.js";
import { InterviewDomainError } from "./interview.errors.js";
import { InterviewLockManager } from "./interview-lock-manager.js";
import { InterviewRepository } from "./interview.repository.js";
import { InterviewContextBuilder } from "./interview-context.js";
import type { CreateInterviewRequest } from "./interview.schemas.js";
import {
  isInterviewStatus,
  transitionInterview,
  type InterviewAction,
} from "./interview-state-machine.js";
import { AnswerEvaluationContextBuilder } from "./evaluation-context.js";
import {
  InterviewAgentRunAbortedError,
  InterviewAgentRunTimeoutError,
  InterviewOrchestrator,
} from "./interview-orchestrator.js";
import { InterviewEventService } from "./interview-events.js";
import { buildEvaluationKnowledgeGaps } from "../knowledge/index.js";
import { InterviewReportService } from "./interview-report.service.js";

export class InterviewService {
  constructor(
    private readonly repository: InterviewRepository,
    private readonly locks: InterviewLockManager,
    private readonly contextBuilder: InterviewContextBuilder,
    private readonly evaluationContextBuilder: AnswerEvaluationContextBuilder,
    private readonly orchestrator: InterviewOrchestrator,
    private readonly events: InterviewEventService,
    private readonly reports: InterviewReportService,
  ) {}

  async create(input: CreateInterviewRequest) {
    const user = await this.repository.findUser(input.userId);
    if (!user) {
      throw new InterviewDomainError("USER_NOT_FOUND", "Candidate was not found", 404);
    }

    const resume = input.resumeId
      ? await this.repository.findResume(input.userId, input.resumeId)
      : await this.repository.findLatestResume(input.userId);
    if (input.resumeId && !resume) {
      throw new InterviewDomainError(
        "RESUME_NOT_FOUND",
        "Resume does not belong to the candidate",
        404,
      );
    }

    const job = input.jobId
      ? await this.repository.findJob(input.userId, input.jobId)
      : await this.repository.findLatestJobForDirection(
          input.userId,
          input.direction,
        );
    if (input.jobId) {
      if (!job) {
        throw new InterviewDomainError(
          "JOB_NOT_FOUND",
          "Job does not belong to the candidate",
          404,
        );
      }
      if (job.direction !== input.direction) {
        throw new InterviewDomainError(
          "JOB_DIRECTION_MISMATCH",
          "Interview direction must match the selected job",
          409,
        );
      }
    }

    return this.repository.create({
      userId: input.userId,
      direction: input.direction,
      mode: input.mode,
      ...(resume === null ? {} : { resumeId: resume.id }),
      ...(job === null ? {} : { jobId: job.id }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.config === undefined
        ? {}
        : { config: input.config as Prisma.InputJsonValue }),
    });
  }

  async get(userId: string, interviewId: string) {
    return this.requireOwned(userId, interviewId);
  }

  async list(userId: string, limit: number) {
    const user = await this.repository.findUser(userId);
    if (!user) {
      throw new InterviewDomainError(
        "USER_NOT_FOUND",
        "Candidate was not found",
        404,
      );
    }
    return this.repository.listOwned(userId, limit);
  }

  report(userId: string, interviewId: string) {
    return this.reports.get(userId, interviewId);
  }

  start(userId: string, interviewId: string) {
    return this.locks.runExclusive(interviewId, async () => {
      const interview = await this.requireOwned(userId, interviewId);
      if (!isInterviewStatus(interview.status)) {
        throw new InterviewDomainError(
          "INVALID_INTERVIEW_STATUS",
          `Stored interview status ${interview.status} is invalid`,
          500,
        );
      }

      let runningStatus;
      try {
        runningStatus = transitionInterview(interview.status, "START");
      } catch {
        throw new InterviewDomainError(
          "INVALID_INTERVIEW_TRANSITION",
          `Action START is not allowed while interview is ${interview.status}`,
          409,
        );
      }

      const context = await this.contextBuilder.build(userId, interviewId);
      const started = await this.repository.transition({
        id: interview.id,
        userId,
        expectedStatus: interview.status,
        expectedVersion: interview.version,
        nextStatus: runningStatus,
        occurredAt: new Date(),
      });
      if (!started) {
        throw new InterviewDomainError(
          "INTERVIEW_CONFLICT",
          "Interview changed while this request was being processed",
          409,
        );
      }

      const running = await this.requireOwned(userId, interviewId);
      await this.events.publish(interviewId, "interview.started", {
        status: "RUNNING",
        startedAt: running.startedAt?.toISOString() ?? new Date().toISOString(),
      });
      let generated;
      try {
        generated = await this.orchestrator.generateQuestion(context);
      } catch (error: unknown) {
        if (error instanceof InterviewAgentRunAbortedError) {
          throw this.agentOperationAborted();
        }
        const failure = this.agentFailure(
          error,
          "QUESTION_GENERATION_FAILED",
          "Pi Agent could not generate a valid first interview question",
        );
        const failed = await this.repository.transition({
          id: running.id,
          userId,
          expectedStatus: "RUNNING",
          expectedVersion: running.version,
          nextStatus: "FAILED",
          occurredAt: new Date(),
        });
        if (failed) {
          await this.events.publish(interviewId, "interview.failed", {
            status: "FAILED",
            code: failure.code,
            message: failure.message,
          });
        }
        throw failure;
      }

      const normalizedQuestion = generated.question.question
        .trim()
        .toLocaleLowerCase("en-US");
      if (
        context.history.some(
          (item) =>
            item.question.trim().toLocaleLowerCase("en-US") ===
            normalizedQuestion,
        )
      ) {
        const failed = await this.repository.transition({
          id: running.id,
          userId,
          expectedStatus: "RUNNING",
          expectedVersion: running.version,
          nextStatus: "FAILED",
          occurredAt: new Date(),
        });
        if (failed) {
          await this.events.publish(interviewId, "interview.failed", {
            status: "FAILED",
            code: "DUPLICATE_QUESTION",
            message: "Pi Agent generated a duplicate interview question",
          });
        }
        throw new InterviewDomainError(
          "DUPLICATE_QUESTION",
          "Pi Agent generated a question already used in this interview",
          502,
        );
      }

      const saved = await this.repository.saveFirstQuestion({
        id: running.id,
        userId,
        expectedVersion: running.version,
        question: generated.question,
        piSessionId: generated.piSessionId,
        occurredAt: new Date(),
      });
      if (!saved) {
        throw new InterviewDomainError(
          "INTERVIEW_CONFLICT",
          "Interview changed before the generated question could be saved",
          409,
        );
      }
      const ready = await this.requireOwned(userId, interviewId);
      await this.publishQuestion(ready);
      return ready;
    });
  }

  async abort(userId: string, interviewId: string) {
    await this.requireOwned(userId, interviewId);
    this.orchestrator.abortActive(interviewId);
    const cancelled = await this.applyAction(userId, interviewId, "CANCEL");
    await this.events.publish(interviewId, "interview.cancelled", {
      status: "CANCELLED",
      cancelledAt: cancelled.cancelledAt?.toISOString() ?? new Date().toISOString(),
    });
    return cancelled;
  }

  continue(userId: string, interviewId: string) {
    return this.locks.runExclusive(interviewId, async () => {
      const before = await this.requireOwned(userId, interviewId);
      try {
        const advanced = await this.orchestrator.advance(userId, interviewId);
        await this.publishAdvanceOutcome(before.currentTurnNumber, advanced);
        return advanced;
      } catch (error: unknown) {
        if (error instanceof InterviewAgentRunAbortedError) {
          throw this.agentOperationAborted();
        }
        if (error instanceof InterviewAgentRunTimeoutError) {
          throw this.agentOperationTimedOut(error);
        }
        throw error;
      }
    });
  }

  answer(
    userId: string,
    interviewId: string,
    turnNumber: number,
    answer: string,
  ) {
    return this.locks.runExclusive(interviewId, async () => {
      const interview = await this.requireOwned(userId, interviewId);
      if (!isInterviewStatus(interview.status)) {
        throw new InterviewDomainError(
          "INVALID_INTERVIEW_STATUS",
          `Stored interview status ${interview.status} is invalid`,
          500,
        );
      }
      try {
        transitionInterview(interview.status, "SUBMIT_ANSWER");
      } catch {
        throw new InterviewDomainError(
          "INVALID_INTERVIEW_TRANSITION",
          `Action SUBMIT_ANSWER is not allowed while interview is ${interview.status}`,
          409,
        );
      }

      if (turnNumber !== interview.currentTurnNumber) {
        throw new InterviewDomainError(
          "STALE_INTERVIEW_TURN",
          `Answer targets turn ${turnNumber}, but the current turn is ${interview.currentTurnNumber}`,
          409,
        );
      }

      const turn = await this.repository.findTurnForEvaluation(
        interview.id,
        interview.currentTurnNumber,
      );
      if (!turn || turn.question === null || turn.status !== "ASKED") {
        throw new InterviewDomainError(
          "INTERVIEW_TURN_NOT_READY",
          "The current interview turn is not waiting for an answer",
          409,
        );
      }
      const evaluationContext = await this.evaluationContextBuilder.build(
        userId,
        interview.id,
        interview.currentTurnNumber,
        answer,
      );
      const submitted = await this.repository.submitAnswer({
        id: interview.id,
        userId,
        turnId: turn.id,
        expectedVersion: interview.version,
        answer,
        occurredAt: new Date(),
      });
      if (!submitted) {
        throw new InterviewDomainError(
          "INTERVIEW_CONFLICT",
          "Interview changed before the answer could be saved",
          409,
        );
      }
      await this.events.publish(interviewId, "answer.received", { turnNumber });

      const evaluating = await this.requireOwned(userId, interviewId);
      let result;
      try {
        result = await this.orchestrator.evaluateAnswer(evaluationContext);
      } catch (error: unknown) {
        if (error instanceof InterviewAgentRunAbortedError) {
          throw this.agentOperationAborted();
        }
        const failure = this.agentFailure(
          error,
          "ANSWER_EVALUATION_FAILED",
          "Pi Agent could not produce a valid answer evaluation",
        );
        const failed = await this.repository.transition({
          id: evaluating.id,
          userId,
          expectedStatus: "EVALUATING",
          expectedVersion: evaluating.version,
          nextStatus: "FAILED",
          occurredAt: new Date(),
        });
        if (failed) {
          await this.events.publish(interviewId, "interview.failed", {
            status: "FAILED",
            code: failure.code,
            message: failure.message,
          });
        }
        throw failure;
      }

      const saved = await this.repository.saveEvaluation({
        id: evaluating.id,
        userId,
        turnId: turn.id,
        expectedVersion: evaluating.version,
        analysis: result.analysis,
        piSessionId: result.piSessionId,
        knowledgeArea:
          evaluationContext.turn.topic ?? "General technical knowledge",
        knowledgeGaps: buildEvaluationKnowledgeGaps(
          {
            topic: evaluationContext.turn.topic,
            question: evaluationContext.turn.question,
            answer: evaluationContext.answer,
          },
          result.analysis,
          result.knowledgeGaps ?? [],
        ),
      });
      if (!saved) {
        throw new InterviewDomainError(
          "INTERVIEW_CONFLICT",
          "Interview changed before the evaluation could be saved",
          409,
        );
      }
      await this.events.publish(interviewId, "evaluation.completed", {
        turnNumber,
        correctness: result.analysis.correctness,
        completeness: result.analysis.completeness,
        depth: result.analysis.depth,
        expression: result.analysis.expression,
        missingPoints: result.analysis.missingPoints,
        misconceptions: result.analysis.misconceptions,
        expressionIssues: result.analysis.expressionIssues,
        nextAction: result.analysis.nextAction,
      });
      try {
        const advanced = await this.orchestrator.advance(userId, interviewId);
        await this.publishAdvanceOutcome(turnNumber, advanced);
        return advanced;
      } catch (error: unknown) {
        if (error instanceof InterviewAgentRunAbortedError) {
          throw this.agentOperationAborted();
        }
        if (error instanceof InterviewAgentRunTimeoutError) {
          throw this.agentOperationTimedOut(error);
        }
        throw error;
      }
    });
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

  private applyAction(userId: string, interviewId: string, action: InterviewAction) {
    return this.locks.runExclusive(interviewId, async () => {
      const interview = await this.requireOwned(userId, interviewId);
      if (!isInterviewStatus(interview.status)) {
        throw new InterviewDomainError(
          "INVALID_INTERVIEW_STATUS",
          `Stored interview status ${interview.status} is invalid`,
          500,
        );
      }

      let nextStatus;
      try {
        nextStatus = transitionInterview(interview.status, action);
      } catch {
        throw new InterviewDomainError(
          "INVALID_INTERVIEW_TRANSITION",
          `Action ${action} is not allowed while interview is ${interview.status}`,
          409,
        );
      }

      const transitioned = await this.repository.transition({
        id: interview.id,
        userId,
        expectedStatus: interview.status,
        expectedVersion: interview.version,
        nextStatus,
        occurredAt: new Date(),
      });
      if (!transitioned) {
        throw new InterviewDomainError(
          "INTERVIEW_CONFLICT",
          "Interview changed while this request was being processed",
          409,
        );
      }
      return this.requireOwned(userId, interviewId);
    });
  }

  private agentOperationAborted(): InterviewDomainError {
    return new InterviewDomainError(
      "INTERVIEW_OPERATION_ABORTED",
      "The active Agent operation was aborted",
      409,
    );
  }

  private agentOperationTimedOut(
    error: InterviewAgentRunTimeoutError,
  ): InterviewDomainError {
    return new InterviewDomainError(
      "AGENT_OPERATION_TIMEOUT",
      `The ${error.operationName} Agent operation timed out`,
      504,
    );
  }

  private agentFailure(
    error: unknown,
    fallbackCode: string,
    fallbackMessage: string,
  ): InterviewDomainError {
    if (error instanceof InterviewAgentRunTimeoutError) {
      return this.agentOperationTimedOut(error);
    }
    return new InterviewDomainError(fallbackCode, fallbackMessage, 502);
  }

  private async publishQuestion(
    interview: Awaited<ReturnType<InterviewRepository["findOwnedById"]>> & {},
  ): Promise<void> {
    const turn = interview.turns.find(
      (candidate) => candidate.turnNumber === interview.currentTurnNumber,
    );
    if (!turn || turn.question === null) {
      return;
    }
    await this.events.publish(interview.id, "question.generated", {
      turnNumber: turn.turnNumber,
      question: turn.question,
      questionType: turn.questionType,
      knowledgeArea: turn.knowledgeArea,
    });
  }

  private async publishAdvanceOutcome(
    previousTurnNumber: number,
    interview: Awaited<ReturnType<InterviewRepository["findOwnedById"]>> & {},
  ): Promise<void> {
    if (interview.status === "COMPLETED") {
      await this.events.publish(interview.id, "interview.completed", {
        status: "COMPLETED",
        completedAt: interview.completedAt?.toISOString() ?? new Date().toISOString(),
      });
      return;
    }
    if (interview.currentTurnNumber <= previousTurnNumber) {
      return;
    }
    const turn = interview.turns.find(
      (candidate) => candidate.turnNumber === interview.currentTurnNumber,
    );
    if (!turn || turn.question === null) {
      return;
    }
    await this.events.publish(
      interview.id,
      turn.questionType === "FOLLOW_UP"
        ? "followup.generated"
        : "question.generated",
      {
        turnNumber: turn.turnNumber,
        question: turn.question,
        questionType: turn.questionType,
        knowledgeArea: turn.knowledgeArea,
      },
    );
  }
}
