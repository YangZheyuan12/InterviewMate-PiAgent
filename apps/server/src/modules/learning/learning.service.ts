import { LearningDomainError } from "./learning.errors.js";
import type { LearningPlanGenerator } from "./learning-plan-generator.js";
import { LearningRepository } from "./learning.repository.js";
import type {
  CreateStudyPlanInput,
  GeneratedLearningPlan,
  UpdateStudyTaskInput,
} from "./learning.schemas.js";

const allowedTransitions = {
  TODO: new Set(["TODO", "IN_PROGRESS", "COMPLETED"]),
  IN_PROGRESS: new Set(["TODO", "IN_PROGRESS", "COMPLETED"]),
  COMPLETED: new Set(["COMPLETED"]),
} as const;

function validateGeneratedPlan(
  plan: GeneratedLearningPlan,
  durationDays: number,
  gapIds: Set<string>,
): void {
  const coveredGapIds = new Set<string>();
  for (const task of plan.tasks) {
    if (task.dayNumber > durationDays) {
      throw new LearningDomainError(
        "INVALID_AGENT_OUTPUT",
        `Generated task day ${task.dayNumber} exceeds plan duration ${durationDays}`,
        502,
      );
    }
    for (const gapId of task.sourceGapIds) {
      if (!gapIds.has(gapId)) {
        throw new LearningDomainError(
          "INVALID_AGENT_OUTPUT",
          "Generated learning plan referenced a knowledge gap outside the selected interview",
          502,
        );
      }
      coveredGapIds.add(gapId);
    }
  }
  const uncovered = [...gapIds].filter((gapId) => !coveredGapIds.has(gapId));
  if (uncovered.length > 0) {
    throw new LearningDomainError(
      "INVALID_AGENT_OUTPUT",
      `Generated learning plan did not cover ${uncovered.length} knowledge gap(s)`,
      502,
    );
  }
}

export class LearningService {
  constructor(
    private readonly repository: LearningRepository,
    private readonly generator: LearningPlanGenerator,
  ) {}

  async create(input: CreateStudyPlanInput) {
    const source = await this.repository.findPlanningContext(
      input.userId,
      input.interviewId,
    );
    if (!source) {
      throw new LearningDomainError(
        "INTERVIEW_NOT_FOUND",
        "Interview was not found",
        404,
      );
    }
    if (source.status !== "COMPLETED") {
      throw new LearningDomainError(
        "INTERVIEW_NOT_COMPLETED",
        "A learning plan can only be generated from a completed interview",
        409,
      );
    }
    if (source.studyPlan) {
      throw new LearningDomainError(
        "STUDY_PLAN_EXISTS",
        "This interview already has a learning plan",
        409,
      );
    }
    if (source.knowledgeGaps.length === 0) {
      throw new LearningDomainError(
        "NO_OPEN_KNOWLEDGE_GAPS",
        "The interview has no open knowledge gaps to schedule",
        409,
      );
    }

    const context = {
      userId: input.userId,
      interviewId: input.interviewId,
      durationDays: input.durationDays,
      gaps: [...source.knowledgeGaps]
        .sort((left, right) => {
          const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
          return (
            (rank[left.severity as keyof typeof rank] ?? 3) -
            (rank[right.severity as keyof typeof rank] ?? 3)
          );
        })
        .map((gap) => ({
        id: gap.id,
        type: gap.type,
        title: gap.title,
        summary: gap.summary,
        evidence: gap.evidence,
        severity: gap.severity,
        knowledgeNodes: gap.nodes.map((link) => link.knowledgeNode.name),
        })),
    };

    let generated;
    try {
      generated = await this.generator.generate(context);
    } catch (error: unknown) {
      throw new LearningDomainError(
        "LEARNING_PLAN_GENERATION_FAILED",
        "Pi Agent failed to generate a valid learning plan",
        502,
        { cause: error },
      );
    }
    validateGeneratedPlan(
      generated.plan,
      input.durationDays,
      new Set(source.knowledgeGaps.map((gap) => gap.id)),
    );
    return this.repository.create({
      userId: input.userId,
      interviewId: input.interviewId,
      durationDays: input.durationDays,
      piSessionId: generated.piSessionId,
      plan: generated.plan,
    });
  }

  list(userId: string) {
    return this.repository.list(userId);
  }

  async get(userId: string, planId: string) {
    const plan = await this.repository.findById(userId, planId);
    if (!plan) {
      throw new LearningDomainError(
        "STUDY_PLAN_NOT_FOUND",
        "Study plan was not found",
        404,
      );
    }
    return plan;
  }

  async updateTask(
    userId: string,
    planId: string,
    taskId: string,
    input: UpdateStudyTaskInput,
  ) {
    const task = await this.repository.findTask(userId, planId, taskId);
    if (!task) {
      throw new LearningDomainError(
        "STUDY_TASK_NOT_FOUND",
        "Study task was not found",
        404,
      );
    }
    if (task.status === "COMPLETED") {
      if (input.status !== "COMPLETED") {
        throw new LearningDomainError(
          "STUDY_TASK_COMPLETED",
          "A completed study task cannot be reopened",
          409,
        );
      }
      if (task.retestScore !== null) {
        if (
          input.retestScore === undefined ||
          input.retestScore === task.retestScore
        ) {
          return this.get(userId, planId);
        }
        throw new LearningDomainError(
          "RETEST_ALREADY_RECORDED",
          "The retest result for this task has already been recorded",
          409,
        );
      }
      if (input.retestScore === undefined) {
        return this.get(userId, planId);
      }
    } else if (task.studyPlan.status === "COMPLETED") {
      throw new LearningDomainError(
        "STUDY_PLAN_COMPLETED",
        "A completed study plan cannot be changed",
        409,
      );
    }
    const current = task.status as keyof typeof allowedTransitions;
    if (!allowedTransitions[current]?.has(input.status)) {
      throw new LearningDomainError(
        "INVALID_TASK_TRANSITION",
        `Cannot move a study task from ${task.status} to ${input.status}`,
        409,
      );
    }
    return this.repository.updateTask(
      userId,
      planId,
      taskId,
      input.status,
      input.retestScore,
    );
  }
}
