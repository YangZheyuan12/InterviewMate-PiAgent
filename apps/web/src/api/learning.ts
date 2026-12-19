import type { InterviewMode, JobDirection } from "@interview-mate/shared";
import { apiJson, apiRequest } from "./client";

export interface LearningResourceView {
  title: string;
  url?: string;
}

export interface StudyTaskView {
  id: string;
  dayNumber: number;
  position: number;
  priority: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  description: string;
  estimatedMinutes: number;
  retestQuestion: string;
  status: "TODO" | "IN_PROGRESS" | "COMPLETED";
  retestScore: number | null;
  completedAt: string | null;
  resources: LearningResourceView[];
  knowledgeNode: { id: string; name: string; category: string | null };
  gapLinks: Array<{
    knowledgeGap: {
      id: string;
      type: string;
      title: string;
      severity: "HIGH" | "MEDIUM" | "LOW";
      status: string;
    };
  }>;
}

export interface StudyPlanView {
  id: string;
  sourceInterviewId: string;
  title: string;
  summary: string;
  status: "ACTIVE" | "COMPLETED";
  durationDays: number;
  createdAt: string;
  completedAt: string | null;
  sourceInterview: {
    id: string;
    title: string | null;
    direction: JobDirection;
    mode: InterviewMode;
  };
  tasks: StudyTaskView[];
}

export function listStudyPlans(userId: string): Promise<StudyPlanView[]> {
  const query = new URLSearchParams({ userId });
  return apiRequest(`/api/study-plans?${query.toString()}`);
}

export function createStudyPlan(
  userId: string,
  interviewId: string,
  durationDays: number,
): Promise<StudyPlanView> {
  return apiJson("/api/study-plans", "POST", {
    userId,
    interviewId,
    durationDays,
  });
}

export function updateStudyTask(
  userId: string,
  planId: string,
  taskId: string,
  status: StudyTaskView["status"],
  retestScore?: number,
): Promise<StudyPlanView> {
  return apiJson(`/api/study-plans/${planId}/tasks/${taskId}`, "PATCH", {
    userId,
    status,
    ...(retestScore === undefined ? {} : { retestScore }),
  });
}
