import type { Prisma } from "../../generated/prisma/client.js";
import type { PrismaClient } from "../../infrastructure/database/index.js";
import type {
  GeneratedLearningPlan,
  StudyTaskStatus,
} from "./learning.schemas.js";

function normalizeKnowledgeName(name: string): string {
  return name.trim().toLocaleLowerCase("en-US");
}

const planInclude = {
  sourceInterview: {
    select: { id: true, title: true, direction: true, mode: true },
  },
  tasks: {
    orderBy: [{ dayNumber: "asc" as const }, { position: "asc" as const }],
    include: {
      knowledgeNode: { select: { id: true, name: true, category: true } },
      gapLinks: {
        include: {
          knowledgeGap: {
            select: {
              id: true,
              type: true,
              title: true,
              severity: true,
              status: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.StudyPlanInclude;

export interface CreateStoredLearningPlanInput {
  userId: string;
  interviewId: string;
  durationDays: number;
  piSessionId: string;
  plan: GeneratedLearningPlan;
}

export class LearningRepository {
  constructor(private readonly database: PrismaClient) {}

  findPlanningContext(userId: string, interviewId: string) {
    return this.database.interview.findFirst({
      where: { id: interviewId, userId },
      select: {
        id: true,
        status: true,
        knowledgeGaps: {
          where: { status: "OPEN" },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            type: true,
            title: true,
            summary: true,
            evidence: true,
            severity: true,
            nodes: {
              orderBy: { relevance: "desc" },
              select: { knowledgeNode: { select: { name: true } } },
            },
          },
        },
        studyPlan: { select: { id: true } },
      },
    });
  }

  async create(input: CreateStoredLearningPlanInput) {
    const planId = await this.database.$transaction(async (transaction) => {
      const created = await transaction.studyPlan.create({
        data: {
          userId: input.userId,
          sourceInterviewId: input.interviewId,
          piSessionId: input.piSessionId,
          title: input.plan.title,
          summary: input.plan.summary,
          durationDays: input.durationDays,
        },
      });
      const positions = new Map<number, number>();

      for (const task of input.plan.tasks) {
        const position = (positions.get(task.dayNumber) ?? 0) + 1;
        positions.set(task.dayNumber, position);
        const normalizedName = normalizeKnowledgeName(task.knowledgeNode);
        const node = await transaction.knowledgeNode.upsert({
          where: {
            userId_normalizedName: {
              userId: input.userId,
              normalizedName,
            },
          },
          create: {
            userId: input.userId,
            name: task.knowledgeNode,
            normalizedName,
          },
          update: { name: task.knowledgeNode },
        });
        await transaction.studyTask.create({
          data: {
            studyPlanId: created.id,
            knowledgeNodeId: node.id,
            dayNumber: task.dayNumber,
            position,
            priority: task.priority,
            title: task.title,
            description: task.description,
            estimatedMinutes: task.estimatedMinutes,
            resources: task.resources,
            retestQuestion: task.retestQuestion,
            gapLinks: {
              create: [...new Set(task.sourceGapIds)].map((knowledgeGapId) => ({
                knowledgeGapId,
              })),
            },
          },
        });
      }
      return created.id;
    });
    return this.findById(input.userId, planId);
  }

  list(userId: string) {
    return this.database.studyPlan.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: planInclude,
    });
  }

  findById(userId: string, planId: string) {
    return this.database.studyPlan.findFirst({
      where: { id: planId, userId },
      include: planInclude,
    });
  }

  findTask(userId: string, planId: string, taskId: string) {
    return this.database.studyTask.findFirst({
      where: { id: taskId, studyPlanId: planId, studyPlan: { userId } },
      include: {
        studyPlan: { select: { id: true, status: true } },
        knowledgeNode: true,
        gapLinks: { select: { knowledgeGapId: true } },
      },
    });
  }

  async updateTask(
    userId: string,
    planId: string,
    taskId: string,
    status: StudyTaskStatus,
    retestScore: number | undefined,
  ) {
    await this.database.$transaction(async (transaction) => {
      const task = await transaction.studyTask.update({
        where: { id: taskId },
        data: {
          status,
          ...(status === "COMPLETED" ? { completedAt: new Date() } : { completedAt: null }),
          ...(retestScore === undefined ? {} : { retestScore }),
        },
        include: {
          knowledgeNode: true,
          gapLinks: { select: { knowledgeGapId: true } },
        },
      });

      if (status === "COMPLETED" && retestScore !== undefined) {
        const normalizedName = normalizeKnowledgeName(task.knowledgeNode.name);
        const skillStatus = retestScore >= 80 ? "VERIFIED" : retestScore < 60 ? "WEAK" : "UNVERIFIED";
        const existing = await transaction.candidateSkill.findUnique({
          where: { userId_normalizedName: { userId, normalizedName } },
        });
        await transaction.candidateSkill.upsert({
          where: { userId_normalizedName: { userId, normalizedName } },
          create: {
            userId,
            name: task.knowledgeNode.name,
            normalizedName,
            status: skillStatus,
            confidence: retestScore / 100,
            source: "study-plan-retest",
            evidence: { planId, taskId, retestScore },
          },
          update: {
            name: task.knowledgeNode.name,
            status:
              retestScore >= 80 || retestScore < 60
                ? skillStatus
                : (existing?.status ?? "UNVERIFIED"),
            confidence: retestScore / 100,
            source: "study-plan-retest",
            evidence: { planId, taskId, retestScore },
          },
        });

        if (retestScore >= 80) {
          for (const link of task.gapLinks) {
            const remaining = await transaction.studyTaskGap.count({
              where: {
                knowledgeGapId: link.knowledgeGapId,
                studyTask: {
                  OR: [
                    { status: { not: "COMPLETED" } },
                    { retestScore: null },
                    { retestScore: { lt: 80 } },
                  ],
                },
              },
            });
            if (remaining === 0) {
              await transaction.knowledgeGap.update({
                where: { id: link.knowledgeGapId },
                data: { status: "RESOLVED", resolvedAt: new Date() },
              });
            }
          }
        }
      }

      const incompleteCount = await transaction.studyTask.count({
        where: { studyPlanId: planId, status: { not: "COMPLETED" } },
      });
      await transaction.studyPlan.update({
        where: { id: planId },
        data:
          incompleteCount === 0
            ? { status: "COMPLETED", completedAt: new Date() }
            : { status: "ACTIVE", completedAt: null },
      });
    });
    return this.findById(userId, planId);
  }
}
