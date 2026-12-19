import type { Prisma } from "../../generated/prisma/client.js";
import type { PrismaClient } from "../../infrastructure/database/index.js";
import type { InterviewStatus } from "./interview-state-machine.js";
import type { GeneratedQuestion } from "./question.schemas.js";
import type { AnswerAnalysis } from "./evaluation.schemas.js";
import type { KnowledgeGapSubmission } from "../knowledge/index.js";

export interface CreateInterviewRecordInput {
  userId: string;
  resumeId?: string;
  jobId?: string;
  title?: string;
  direction: string;
  mode: string;
  config?: Prisma.InputJsonValue;
}

export interface TransitionInterviewInput {
  id: string;
  userId: string;
  expectedStatus: InterviewStatus;
  expectedVersion: number;
  nextStatus: InterviewStatus;
  occurredAt: Date;
}

export interface SaveFirstQuestionInput {
  id: string;
  userId: string;
  expectedVersion: number;
  question: GeneratedQuestion;
  piSessionId: string;
  occurredAt: Date;
}

export interface SubmitAnswerInput {
  id: string;
  userId: string;
  turnId: string;
  expectedVersion: number;
  answer: string;
  occurredAt: Date;
}

export interface SaveEvaluationInput {
  id: string;
  userId: string;
  turnId: string;
  expectedVersion: number;
  analysis: AnswerAnalysis;
  piSessionId: string;
  knowledgeArea: string;
  knowledgeGaps: KnowledgeGapSubmission[];
}

export interface SaveNextTurnInput {
  id: string;
  userId: string;
  expectedStatus: "EVALUATING" | "FOLLOW_UP";
  expectedVersion: number;
  expectedCurrentTurnNumber: number;
  question: {
    text: string;
    type: string;
    knowledgeArea: string;
    metadata: Prisma.InputJsonValue;
  };
  piSessionId?: string;
  occurredAt: Date;
}

class InterviewWriteConflict extends Error {}

function normalizeKnowledgeName(name: string): string {
  return name.trim().toLocaleLowerCase("en-US");
}

const interviewDetail = {
  resume: { select: { id: true, title: true, originalFileName: true } },
  job: { select: { id: true, title: true, company: true, direction: true } },
  turns: {
    orderBy: { turnNumber: "asc" as const },
    select: {
      id: true,
      interviewId: true,
      turnNumber: true,
      status: true,
      questionType: true,
      knowledgeArea: true,
      question: true,
      answer: true,
      askedAt: true,
      answeredAt: true,
      createdAt: true,
      updatedAt: true,
      evaluation: {
        select: {
          id: true,
          interviewTurnId: true,
          correctness: true,
          completeness: true,
          depth: true,
          expression: true,
          missingPoints: true,
          misconceptions: true,
          expressionIssues: true,
          nextAction: true,
          nextQuestion: true,
          createdAt: true,
        },
      },
    },
  },
};

export class InterviewRepository {
  constructor(private readonly database: PrismaClient) {}

  findUser(userId: string) {
    return this.database.user.findUnique({ where: { id: userId } });
  }

  findResume(userId: string, resumeId: string) {
    return this.database.resume.findFirst({ where: { id: resumeId, userId } });
  }

  findLatestResume(userId: string) {
    return this.database.resume.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
  }

  findJob(userId: string, jobId: string) {
    return this.database.job.findFirst({ where: { id: jobId, userId } });
  }

  findLatestJobForDirection(userId: string, direction: string) {
    return this.database.job.findFirst({
      where: { userId, direction },
      orderBy: { createdAt: "desc" },
    });
  }

  create(input: CreateInterviewRecordInput) {
    return this.database.interview.create({
      data: {
        userId: input.userId,
        direction: input.direction,
        mode: input.mode,
        ...(input.resumeId === undefined ? {} : { resumeId: input.resumeId }),
        ...(input.jobId === undefined ? {} : { jobId: input.jobId }),
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.config === undefined ? {} : { config: input.config }),
      },
      include: interviewDetail,
    });
  }

  findOwnedById(userId: string, interviewId: string) {
    return this.database.interview.findFirst({
      where: { id: interviewId, userId },
      include: interviewDetail,
    });
  }

  listOwned(userId: string, limit: number) {
    return this.database.interview.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        direction: true,
        mode: true,
        status: true,
        currentTurnNumber: true,
        startedAt: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
        resume: { select: { id: true, title: true } },
        job: { select: { id: true, title: true, company: true } },
        _count: { select: { turns: true, knowledgeGaps: true } },
      },
    });
  }

  findTurnForEvaluation(interviewId: string, turnNumber: number) {
    return this.database.interviewTurn.findUnique({
      where: { interviewId_turnNumber: { interviewId, turnNumber } },
    });
  }

  findTurnForOrchestration(interviewId: string, turnNumber: number) {
    return this.database.interviewTurn.findUnique({
      where: { interviewId_turnNumber: { interviewId, turnNumber } },
      include: { evaluation: true },
    });
  }

  async transition(input: TransitionInterviewInput): Promise<boolean> {
    const timestampField =
      input.nextStatus === "RUNNING"
        ? { startedAt: input.occurredAt }
        : input.nextStatus === "COMPLETED"
          ? { completedAt: input.occurredAt }
          : input.nextStatus === "CANCELLED"
            ? { cancelledAt: input.occurredAt }
            : input.nextStatus === "FAILED"
              ? { failedAt: input.occurredAt }
              : {};
    const result = await this.database.interview.updateMany({
      where: {
        id: input.id,
        userId: input.userId,
        status: input.expectedStatus,
        version: input.expectedVersion,
      },
      data: {
        status: input.nextStatus,
        version: { increment: 1 },
        ...timestampField,
      },
    });
    return result.count === 1;
  }

  saveFirstQuestion(input: SaveFirstQuestionInput): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const updated = await transaction.interview.updateMany({
        where: {
          id: input.id,
          userId: input.userId,
          status: "RUNNING",
          version: input.expectedVersion,
          currentTurnNumber: 0,
        },
        data: {
          status: "WAITING_ANSWER",
          currentTurnNumber: 1,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        return false;
      }

      await transaction.interviewTurn.create({
        data: {
          interviewId: input.id,
          turnNumber: 1,
          status: "ASKED",
          questionType: input.question.questionType,
          knowledgeArea: input.question.topic,
          question: input.question.question,
          askedAt: input.occurredAt,
          metadata: {
            difficulty: input.question.difficulty,
            evidence: input.question.evidence,
            expectedKeyPoints: input.question.expectedKeyPoints,
            piSessionId: input.piSessionId,
            kind: "PRIMARY",
          },
        },
      });
      const agentSession = await transaction.agentSession.upsert({
        where: { piSessionId: input.piSessionId },
        create: {
          userId: input.userId,
          piSessionId: input.piSessionId,
          status: "COMPLETED",
          lastActiveAt: input.occurredAt,
          endedAt: input.occurredAt,
          metadata: {
            interviewId: input.id,
            operation: "question_generation",
            turnNumber: 1,
          },
        },
        update: {
          status: "COMPLETED",
          lastActiveAt: input.occurredAt,
          endedAt: input.occurredAt,
        },
      });
      await transaction.interview.update({
        where: { id: input.id },
        data: { agentSessionId: agentSession.id },
      });
      return true;
    });
  }

  async submitAnswer(input: SubmitAnswerInput): Promise<boolean> {
    try {
      await this.database.$transaction(async (transaction) => {
        const interview = await transaction.interview.updateMany({
          where: {
            id: input.id,
            userId: input.userId,
            status: "WAITING_ANSWER",
            version: input.expectedVersion,
          },
          data: {
            status: "EVALUATING",
            version: { increment: 1 },
          },
        });
        if (interview.count !== 1) {
          throw new InterviewWriteConflict();
        }

        const turn = await transaction.interviewTurn.updateMany({
          where: {
            id: input.turnId,
            interviewId: input.id,
            status: "ASKED",
            answer: null,
          },
          data: {
            status: "ANSWERED",
            answer: input.answer,
            answeredAt: input.occurredAt,
          },
        });
        if (turn.count !== 1) {
          throw new InterviewWriteConflict();
        }
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof InterviewWriteConflict) {
        return false;
      }
      throw error;
    }
  }

  async saveEvaluation(input: SaveEvaluationInput): Promise<boolean> {
    try {
      await this.database.$transaction(async (transaction) => {
        const interview = await transaction.interview.updateMany({
          where: {
            id: input.id,
            userId: input.userId,
            status: "EVALUATING",
            version: input.expectedVersion,
          },
          data: { version: { increment: 1 } },
        });
        if (interview.count !== 1) {
          throw new InterviewWriteConflict();
        }

        const turn = await transaction.interviewTurn.updateMany({
          where: {
            id: input.turnId,
            interviewId: input.id,
            status: "ANSWERED",
          },
          data: { status: "EVALUATED" },
        });
        if (turn.count !== 1) {
          throw new InterviewWriteConflict();
        }

        await transaction.evaluation.create({
          data: {
            interviewTurnId: input.turnId,
            correctness: input.analysis.correctness,
            completeness: input.analysis.completeness,
            depth: input.analysis.depth,
            expression: input.analysis.expression,
            missingPoints: input.analysis.missingPoints,
            misconceptions: input.analysis.misconceptions,
            expressionIssues: input.analysis.expressionIssues,
            nextAction: input.analysis.nextAction,
            ...(input.analysis.nextQuestion === undefined
              ? {}
              : { nextQuestion: input.analysis.nextQuestion }),
            rawAnalysis: { piSessionId: input.piSessionId },
          },
        });

        const occurredAt = new Date();
        await transaction.agentSession.upsert({
          where: { piSessionId: input.piSessionId },
          create: {
            userId: input.userId,
            piSessionId: input.piSessionId,
            status: "COMPLETED",
            lastActiveAt: occurredAt,
            endedAt: occurredAt,
            metadata: {
              interviewId: input.id,
              operation: "answer_evaluation",
              interviewTurnId: input.turnId,
            },
          },
          update: {
            status: "COMPLETED",
            lastActiveAt: occurredAt,
            endedAt: occurredAt,
          },
        });

        for (const gap of input.knowledgeGaps) {
          const nodeNamesByNormalizedName = new Map<string, string>();
          for (const name of gap.knowledgeNodes) {
            const trimmedName = name.trim();
            nodeNamesByNormalizedName.set(
              normalizeKnowledgeName(trimmedName),
              trimmedName,
            );
          }
          const nodeNames = [...nodeNamesByNormalizedName.values()];
          const nodes = [];
          for (const nodeName of nodeNames) {
            const normalizedName = normalizeKnowledgeName(nodeName);
            nodes.push(
              await transaction.knowledgeNode.upsert({
                where: {
                  userId_normalizedName: {
                    userId: input.userId,
                    normalizedName,
                  },
                },
                create: {
                  userId: input.userId,
                  name: nodeName,
                  normalizedName,
                  category:
                    gap.type === "EXPRESSION"
                      ? "COMMUNICATION"
                      : "INTERVIEW_TOPIC",
                },
                update: {},
              }),
            );
          }
          await transaction.knowledgeGap.create({
            data: {
              userId: input.userId,
              interviewId: input.id,
              interviewTurnId: input.turnId,
              type: gap.type,
              title: gap.title,
              summary: gap.summary,
              evidence: gap.evidence,
              severity: gap.severity,
              nodes: {
                create: nodes.map((node) => ({ knowledgeNodeId: node.id })),
              },
            },
          });
        }

        const technicalAverage =
          (input.analysis.correctness +
            input.analysis.completeness +
            input.analysis.depth) /
          3;
        const hasTechnicalGap =
          input.analysis.misconceptions.length > 0 ||
          input.analysis.missingPoints.length > 0 ||
          input.analysis.depth < 60 ||
          input.analysis.correctness < 60 ||
          input.analysis.completeness < 60;
        const isVerified =
          input.analysis.misconceptions.length === 0 &&
          input.analysis.correctness >= 75 &&
          input.analysis.completeness >= 75 &&
          technicalAverage >= 75;
        const normalizedArea = normalizeKnowledgeName(input.knowledgeArea);
        const existingSkill = await transaction.candidateSkill.findUnique({
          where: {
            userId_normalizedName: {
              userId: input.userId,
              normalizedName: normalizedArea,
            },
          },
        });
        const skillStatus = hasTechnicalGap
          ? "WEAK"
          : isVerified
            ? "VERIFIED"
            : (existingSkill?.status ?? "UNVERIFIED");
        const skillEvidence: Prisma.InputJsonValue = {
          source: "interview",
          interviewId: input.id,
          interviewTurnId: input.turnId,
          scores: {
            correctness: input.analysis.correctness,
            completeness: input.analysis.completeness,
            depth: input.analysis.depth,
            expression: input.analysis.expression,
          },
        };
        await transaction.candidateSkill.upsert({
          where: {
            userId_normalizedName: {
              userId: input.userId,
              normalizedName: normalizedArea,
            },
          },
          create: {
            userId: input.userId,
            name: input.knowledgeArea,
            normalizedName: normalizedArea,
            status: skillStatus,
            confidence: Math.min(1, Math.max(0, technicalAverage / 100)),
            source: "interview",
            evidence: skillEvidence,
          },
          update: {
            name: input.knowledgeArea,
            status: skillStatus,
            confidence: Math.min(1, Math.max(0, technicalAverage / 100)),
            source: "interview",
            evidence: skillEvidence,
          },
        });
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof InterviewWriteConflict) {
        return false;
      }
      throw error;
    }
  }

  async saveNextTurn(input: SaveNextTurnInput): Promise<boolean> {
    try {
      await this.database.$transaction(async (transaction) => {
        const interview = await transaction.interview.updateMany({
          where: {
            id: input.id,
            userId: input.userId,
            status: input.expectedStatus,
            version: input.expectedVersion,
            currentTurnNumber: input.expectedCurrentTurnNumber,
          },
          data: {
            status: "WAITING_ANSWER",
            currentTurnNumber: { increment: 1 },
            version: { increment: 1 },
          },
        });
        if (interview.count !== 1) {
          throw new InterviewWriteConflict();
        }

        await transaction.interviewTurn.create({
          data: {
            interviewId: input.id,
            turnNumber: input.expectedCurrentTurnNumber + 1,
            status: "ASKED",
            questionType: input.question.type,
            knowledgeArea: input.question.knowledgeArea,
            question: input.question.text,
            metadata: input.question.metadata,
            askedAt: input.occurredAt,
          },
        });
        if (input.piSessionId !== undefined) {
          await transaction.agentSession.upsert({
            where: { piSessionId: input.piSessionId },
            create: {
              userId: input.userId,
              piSessionId: input.piSessionId,
              status: "COMPLETED",
              lastActiveAt: input.occurredAt,
              endedAt: input.occurredAt,
              metadata: {
                interviewId: input.id,
                operation: "question_generation",
                turnNumber: input.expectedCurrentTurnNumber + 1,
              },
            },
            update: {
              status: "COMPLETED",
              lastActiveAt: input.occurredAt,
              endedAt: input.occurredAt,
            },
          });
        }
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof InterviewWriteConflict) {
        return false;
      }
      throw error;
    }
  }
}
