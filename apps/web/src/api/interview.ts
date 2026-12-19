import type {
  InterviewMode,
  InterviewStatus,
  JobDirection,
} from "@interview-mate/shared";
import { apiJson, apiRequest } from "./client";

export interface InterviewEvaluation {
  correctness: number;
  completeness: number;
  depth: number;
  expression: number;
  missingPoints: string[];
  misconceptions: string[];
  expressionIssues: string[] | null;
  nextAction: "deepen" | "clarify" | "advance" | "finish";
  nextQuestion: string | null;
}

export interface InterviewTurn {
  id: string;
  turnNumber: number;
  status: string;
  questionType: string | null;
  knowledgeArea: string | null;
  question: string | null;
  answer: string | null;
  askedAt: string | null;
  answeredAt: string | null;
  evaluation: InterviewEvaluation | null;
}

export interface InterviewConfig {
  maxQuestions?: number;
  maxFollowUpsPerQuestion?: number;
  durationMinutes?: number;
  knowledgeAreas?: string[];
}

export interface InterviewView {
  id: string;
  userId: string;
  resumeId: string | null;
  jobId: string | null;
  agentSessionId: string | null;
  title: string | null;
  direction: JobDirection;
  mode: InterviewMode;
  status: InterviewStatus;
  config: InterviewConfig | null;
  currentTurnNumber: number;
  version: number;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resume: { id: string; title: string; originalFileName: string | null } | null;
  job: {
    id: string;
    title: string;
    company: string | null;
    direction: JobDirection;
  } | null;
  turns: InterviewTurn[];
}

export interface InterviewListItem {
  id: string;
  title: string | null;
  direction: JobDirection;
  mode: InterviewMode;
  status: InterviewStatus;
  currentTurnNumber: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resume: { id: string; title: string } | null;
  job: { id: string; title: string; company: string | null } | null;
  _count: { turns: number; knowledgeGaps: number };
}

export interface CreateInterviewInput {
  userId: string;
  direction: JobDirection;
  mode: InterviewMode;
  title?: string;
  resumeId?: string;
  jobId?: string;
  config?: {
    maxQuestions: number;
    maxFollowUpsPerQuestion: number;
    durationMinutes: number;
    knowledgeAreas: string[];
  };
}

export type InterviewEventType =
  | "interview.started"
  | "question.generated"
  | "answer.received"
  | "evaluation.completed"
  | "followup.generated"
  | "interview.completed"
  | "interview.failed"
  | "interview.cancelled"
  | "agent.progress";

export interface InterviewEventView {
  id: number;
  interviewId: string;
  type: InterviewEventType;
  payload: Record<string, unknown>;
  occurredAt: string;
}

export interface TopicOutcome {
  knowledgeArea: string;
  averageScore: number;
  status: "WEAK" | "VERIFIED" | "UNVERIFIED";
  evaluatedTurns: number;
}

export interface InterviewReport {
  interview: {
    id: string;
    title: string | null;
    direction: JobDirection;
    mode: InterviewMode;
    status: "COMPLETED";
    startedAt: string | null;
    completedAt: string | null;
  };
  summary: {
    evaluatedTurns: number;
    overallScore: number;
    dimensions: {
      correctness: number;
      completeness: number;
      depth: number;
      expression: number;
    };
  };
  topicOutcomes: TopicOutcome[];
  strengths: TopicOutcome[];
  weaknesses: TopicOutcome[];
  knowledgeGaps: Array<{
    id: string;
    turnNumber: number | null;
    type: "MISCONCEPTION" | "MISSING_KNOWLEDGE" | "INSUFFICIENT_DEPTH" | "EXPRESSION";
    title: string;
    summary: string;
    evidence: string;
    severity: "LOW" | "MEDIUM" | "HIGH";
    status: string;
    knowledgeNodes: Array<{
      id: string;
      name: string;
      category: string;
      relevance: number;
      relatedNodes: Array<{
        id: string;
        name: string;
        relationType: string;
        direction: "OUTGOING" | "INCOMING";
      }>;
    }>;
  }>;
  turns: Array<{
    turnNumber: number;
    questionType: string | null;
    knowledgeArea: string | null;
    question: string | null;
    answer: string | null;
    score: number;
    evaluation: Omit<InterviewEvaluation, "nextQuestion">;
  }>;
  recommendations: string[];
}

export function createInterview(input: CreateInterviewInput): Promise<InterviewView> {
  return apiJson("/api/interviews", "POST", input);
}

export function listInterviews(userId: string, limit = 8): Promise<InterviewListItem[]> {
  const query = new URLSearchParams({ userId, limit: String(limit) });
  return apiRequest(`/api/interviews?${query.toString()}`);
}

export function startInterview(interviewId: string, userId: string): Promise<InterviewView> {
  return apiJson(`/api/interviews/${interviewId}/start`, "POST", { userId });
}

export function submitInterviewAnswer(
  interviewId: string,
  userId: string,
  turnNumber: number,
  answer: string,
): Promise<InterviewView> {
  return apiJson(`/api/interviews/${interviewId}/answer`, "POST", {
    userId,
    turnNumber,
    answer,
  });
}

export function continueInterview(interviewId: string, userId: string): Promise<InterviewView> {
  return apiJson(`/api/interviews/${interviewId}/next`, "POST", { userId });
}

export function abortInterview(interviewId: string, userId: string): Promise<InterviewView> {
  return apiJson(`/api/interviews/${interviewId}/abort`, "POST", { userId });
}

export function fetchInterview(interviewId: string, userId: string): Promise<InterviewView> {
  const query = new URLSearchParams({ userId });
  return apiRequest(`/api/interviews/${interviewId}?${query.toString()}`);
}

export function fetchInterviewReport(
  interviewId: string,
  userId: string,
): Promise<InterviewReport> {
  const query = new URLSearchParams({ userId });
  return apiRequest(`/api/interviews/${interviewId}/report?${query.toString()}`);
}

export function interviewEventUrl(
  interviewId: string,
  userId: string,
  lastEventId?: number,
): string {
  const query = new URLSearchParams({ userId });
  if (lastEventId !== undefined && lastEventId > 0) {
    query.set("lastEventId", String(lastEventId));
  }
  return `/api/interviews/${interviewId}/events?${query.toString()}`;
}
