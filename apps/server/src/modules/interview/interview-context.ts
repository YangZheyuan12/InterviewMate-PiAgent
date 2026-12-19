import type { CandidateProfileResponse } from "@interview-mate/shared";
import { CandidateProfileService } from "../profile/candidate-profile.service.js";
import { ProfileDomainError } from "../profile/profile.errors.js";
import { InterviewDomainError } from "./interview.errors.js";
import { InterviewRepository } from "./interview.repository.js";
import { InterviewConfigSchema } from "./interview.schemas.js";

export interface InterviewQuestionHistoryItem {
  turnNumber: number;
  question: string;
  questionType: string | null;
  knowledgeArea: string | null;
}

export interface InterviewContext {
  interview: {
    id: string;
    direction: string;
    mode: string;
    config: {
      maxQuestions: number;
      maxFollowUpsPerQuestion: number;
      durationMinutes: number;
      knowledgeAreas: string[];
    };
  };
  candidate: CandidateProfileResponse;
  history: InterviewQuestionHistoryItem[];
}

export class InterviewContextBuilder {
  constructor(
    private readonly interviews: InterviewRepository,
    private readonly profiles: CandidateProfileService,
  ) {}

  async build(userId: string, interviewId: string): Promise<InterviewContext> {
    const interview = await this.interviews.findOwnedById(userId, interviewId);
    if (!interview) {
      throw new InterviewDomainError(
        "INTERVIEW_NOT_FOUND",
        "Interview was not found for this candidate",
        404,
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

    let candidate: CandidateProfileResponse;
    try {
      candidate = await this.profiles.getProfile(
        {
          userId,
          ...(interview.resumeId === null
            ? {}
            : { resumeId: interview.resumeId }),
          ...(interview.jobId === null ? {} : { jobId: interview.jobId }),
        },
        { selectLatestSources: false },
      );
    } catch (error: unknown) {
      if (error instanceof ProfileDomainError) {
        throw new InterviewDomainError(
          "INTERVIEW_CONTEXT_UNAVAILABLE",
          error.message,
          error.statusCode,
        );
      }
      throw error;
    }

    return {
      interview: {
        id: interview.id,
        direction: interview.direction,
        mode: interview.mode,
        config: configResult.data,
      },
      candidate,
      history: interview.turns
        .filter((turn) => turn.question !== null)
        .map((turn) => ({
          turnNumber: turn.turnNumber,
          question: turn.question!,
          questionType: turn.questionType,
          knowledgeArea: turn.knowledgeArea,
        })),
    };
  }
}
