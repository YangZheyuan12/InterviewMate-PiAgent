import type { PrismaClient } from "../../infrastructure/database/index.js";

export class InterviewReportRepository {
  constructor(private readonly database: PrismaClient) {}

  findOwnedReport(userId: string, interviewId: string) {
    return this.database.interview.findFirst({
      where: { id: interviewId, userId },
      select: {
        id: true,
        userId: true,
        title: true,
        direction: true,
        mode: true,
        status: true,
        startedAt: true,
        completedAt: true,
        createdAt: true,
        turns: {
          orderBy: { turnNumber: "asc" },
          select: {
            id: true,
            turnNumber: true,
            questionType: true,
            knowledgeArea: true,
            question: true,
            answer: true,
            evaluation: {
              select: {
                correctness: true,
                completeness: true,
                depth: true,
                expression: true,
                missingPoints: true,
                misconceptions: true,
                expressionIssues: true,
                nextAction: true,
              },
            },
          },
        },
        knowledgeGaps: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            interviewTurnId: true,
            type: true,
            title: true,
            summary: true,
            evidence: true,
            severity: true,
            status: true,
            createdAt: true,
            nodes: {
              select: {
                relevance: true,
                knowledgeNode: {
                  select: {
                    id: true,
                    name: true,
                    category: true,
                    outgoing: {
                      select: {
                        relationType: true,
                        target: { select: { id: true, name: true } },
                      },
                    },
                    incoming: {
                      select: {
                        relationType: true,
                        source: { select: { id: true, name: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  }
}
