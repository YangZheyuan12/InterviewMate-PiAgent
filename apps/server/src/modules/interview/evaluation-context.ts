import { InterviewDomainError } from "./interview.errors.js";
import type { InterviewRepository } from "./interview.repository.js";
import { QuestionMetadataSchema } from "./question.schemas.js";

export interface AnswerEvaluationContext {
  interview: {
    id: string;
    userId: string;
    direction: string;
    mode: string;
  };
  turn: {
    id: string;
    turnNumber: number;
    question: string;
    questionType: string | null;
    topic: string | null;
    difficulty: string;
    evidence: string;
    expectedKeyPoints: string[];
  };
  answer: string;
}

export class AnswerEvaluationContextBuilder {
  constructor(private readonly interviews: InterviewRepository) {}

  async build(
    userId: string,
    interviewId: string,
    turnNumber: number,
    answer: string,
  ): Promise<AnswerEvaluationContext> {
    const interview = await this.interviews.findOwnedById(userId, interviewId);
    if (!interview) {
      throw new InterviewDomainError(
        "INTERVIEW_NOT_FOUND",
        "Interview was not found for this candidate",
        404,
      );
    }
    const turn = await this.interviews.findTurnForEvaluation(
      interviewId,
      turnNumber,
    );
    if (!turn || turn.question === null) {
      throw new InterviewDomainError(
        "INTERVIEW_TURN_NOT_FOUND",
        "The current interview question was not found",
        409,
      );
    }
    const metadata = QuestionMetadataSchema.safeParse(turn.metadata);
    if (!metadata.success) {
      throw new InterviewDomainError(
        "QUESTION_RUBRIC_UNAVAILABLE",
        "The current question has no valid evaluation rubric",
        409,
      );
    }

    return {
      interview: {
        id: interview.id,
        userId,
        direction: interview.direction,
        mode: interview.mode,
      },
      turn: {
        id: turn.id,
        turnNumber: turn.turnNumber,
        question: turn.question,
        questionType: turn.questionType,
        topic: turn.knowledgeArea,
        difficulty: metadata.data.difficulty,
        evidence: metadata.data.evidence,
        expectedKeyPoints: metadata.data.expectedKeyPoints,
      },
      answer,
    };
  }
}
