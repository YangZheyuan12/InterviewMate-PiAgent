import type { Prisma } from "../../generated/prisma/client.js";
import type { PrismaClient } from "../../infrastructure/database/index.js";
import type { InterviewMateAgentEvent } from "../../agent/runtime/index.js";
import { InterviewDomainError } from "./interview.errors.js";

export const INTERVIEW_EVENT_TYPES = [
  "interview.started",
  "question.generated",
  "answer.received",
  "evaluation.completed",
  "followup.generated",
  "interview.completed",
  "interview.failed",
  "interview.cancelled",
  "agent.progress",
] as const;

export type InterviewEventType = (typeof INTERVIEW_EVENT_TYPES)[number];
export type AgentOperationName = "question_generation" | "answer_evaluation";

export interface InterviewEventPayloadMap {
  "interview.started": { status: "RUNNING"; startedAt: string };
  "question.generated": QuestionEventPayload;
  "answer.received": { turnNumber: number };
  "evaluation.completed": {
    turnNumber: number;
    correctness: number;
    completeness: number;
    depth: number;
    expression: number;
    missingPoints: string[];
    misconceptions: string[];
    expressionIssues: string[];
    nextAction: string;
  };
  "followup.generated": QuestionEventPayload;
  "interview.completed": { status: "COMPLETED"; completedAt: string };
  "interview.failed": { status: "FAILED"; code: string; message: string };
  "interview.cancelled": { status: "CANCELLED"; cancelledAt: string };
  "agent.progress": {
    operation: AgentOperationName;
    phase: "started" | "tool" | "settled" | "failed";
    label: string;
  };
}

export interface QuestionEventPayload {
  turnNumber: number;
  question: string;
  questionType: string | null;
  knowledgeArea: string | null;
}

export interface InterviewBusinessEvent<
  T extends InterviewEventType = InterviewEventType,
> {
  id: number;
  interviewId: string;
  type: T;
  payload: InterviewEventPayloadMap[T];
  occurredAt: string;
}

type EventListener = (event: InterviewBusinessEvent) => void;

const TERMINAL_EVENTS = new Set<InterviewEventType>([
  "interview.completed",
  "interview.failed",
  "interview.cancelled",
]);

const TOOL_LABELS: Readonly<Record<string, string>> = {
  get_candidate_profile: "读取候选人画像",
  get_job_requirements: "分析岗位要求",
  get_question_history: "检查历史问题",
  generate_question: "生成面试问题",
  evaluate_answer: "分析候选人回答",
};

export class InterviewEventRepository {
  constructor(private readonly database: PrismaClient) {}

  async create<T extends InterviewEventType>(
    interviewId: string,
    type: T,
    payload: InterviewEventPayloadMap[T],
  ): Promise<InterviewBusinessEvent<T>> {
    const event = await this.database.interviewEvent.create({
      data: {
        interviewId,
        type,
        payload: payload as Prisma.InputJsonValue,
      },
    });
    return {
      id: event.id,
      interviewId: event.interviewId,
      type,
      payload,
      occurredAt: event.createdAt.toISOString(),
    };
  }

  async listAfter(
    userId: string,
    interviewId: string,
    afterId: number,
  ): Promise<InterviewBusinessEvent[]> {
    const owned = await this.database.interview.findFirst({
      where: { id: interviewId, userId },
      select: { id: true },
    });
    if (!owned) {
      throw new InterviewDomainError(
        "INTERVIEW_NOT_FOUND",
        "Interview was not found for this candidate",
        404,
      );
    }
    const events = await this.database.interviewEvent.findMany({
      where: { interviewId, id: { gt: afterId } },
      orderBy: { id: "asc" },
    });
    return events.map((event) => ({
      id: event.id,
      interviewId: event.interviewId,
      type: event.type as InterviewEventType,
      payload: event.payload as unknown as InterviewEventPayloadMap[InterviewEventType],
      occurredAt: event.createdAt.toISOString(),
    }));
  }
}

export class InterviewEventService {
  private readonly listeners = new Map<string, Set<EventListener>>();
  private readonly publishTails = new Map<string, Promise<void>>();

  constructor(private readonly repository: InterviewEventRepository) {}

  publish<T extends InterviewEventType>(
    interviewId: string,
    type: T,
    payload: InterviewEventPayloadMap[T],
  ): Promise<InterviewBusinessEvent<T>> {
    const previous = this.publishTails.get(interviewId) ?? Promise.resolve();
    let resolveResult!: (event: InterviewBusinessEvent<T>) => void;
    let rejectResult!: (error: unknown) => void;
    const result = new Promise<InterviewBusinessEvent<T>>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    const work = previous
      .catch(() => undefined)
      .then(async () => {
        try {
          const event = await this.repository.create(interviewId, type, payload);
          this.notify(event);
          resolveResult(event);
        } catch (error: unknown) {
          rejectResult(error);
        }
      });
    this.publishTails.set(interviewId, work);
    void work.finally(() => {
      if (this.publishTails.get(interviewId) === work) {
        this.publishTails.delete(interviewId);
      }
    });
    return result;
  }

  listAfter(userId: string, interviewId: string, afterId: number) {
    return this.repository.listAfter(userId, interviewId, afterId);
  }

  subscribe(interviewId: string, listener: EventListener): () => void {
    const listeners = this.listeners.get(interviewId) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(interviewId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.listeners.delete(interviewId);
      }
    };
  }

  publishAgentProgress(
    interviewId: string,
    operation: AgentOperationName,
    event: InterviewMateAgentEvent,
  ): void {
    const progress = mapAgentProgress(operation, event);
    if (progress !== undefined) {
      void this.publish(interviewId, "agent.progress", progress).catch(
        () => undefined,
      );
    }
  }

  private notify(event: InterviewBusinessEvent): void {
    for (const listener of this.listeners.get(event.interviewId) ?? []) {
      try {
        listener(event);
      } catch {
        // A disconnected SSE client must not interrupt business persistence.
      }
    }
  }
}

export function isTerminalInterviewEvent(type: InterviewEventType): boolean {
  return TERMINAL_EVENTS.has(type);
}

function mapAgentProgress(
  operation: AgentOperationName,
  event: InterviewMateAgentEvent,
): InterviewEventPayloadMap["agent.progress"] | undefined {
  switch (event.type) {
    case "agent.started":
      return { operation, phase: "started", label: "Agent 开始处理" };
    case "agent.tool.started":
      return {
        operation,
        phase: "tool",
        label: TOOL_LABELS[event.toolName] ?? "执行面试领域工具",
      };
    case "agent.settled":
      return { operation, phase: "settled", label: "Agent 处理完成" };
    case "agent.failed":
      return { operation, phase: "failed", label: "Agent 处理失败" };
    default:
      return undefined;
  }
}
