export interface HealthResponse {
  status: "ok";
  service: "interview-mate-server";
  timestamp: string;
  uptimeSeconds: number;
}

export const JOB_DIRECTIONS = [
  "FRONTEND_INTERN",
  "BACKEND_INTERN",
  "AI_AGENT_INTERN",
] as const;

export type JobDirection = (typeof JOB_DIRECTIONS)[number];

export type CandidateSkillStatus =
  | "CLAIMED"
  | "VERIFIED"
  | "WEAK"
  | "UNVERIFIED";

export interface CandidateSkillView {
  id: string;
  name: string;
  category: string | null;
  status: CandidateSkillStatus;
  confidence: number | null;
  source: string | null;
  evidence: unknown;
}

export interface ResumeProjectView {
  name: string;
  summary: string;
  technologies: string[];
  highlights: string[];
  deepDivePoints: string[];
}

export interface TechnicalClaimView {
  skill: string;
  claim: string;
  evidence: string;
}

export interface JobRequirementView {
  skill: string;
  description: string;
  required: boolean;
}

export interface CandidateProfileResponse {
  user: {
    id: string;
    email: string;
    displayName: string | null;
  };
  targetDirection: JobDirection | null;
  sources: {
    resume: {
      id: string;
      title: string;
      originalFileName: string;
      updatedAt: string;
    } | null;
    job: {
      id: string;
      title: string;
      company: string | null;
      direction: JobDirection;
      updatedAt: string;
    } | null;
  };
  skills: {
    claimedSkills: CandidateSkillView[];
    verifiedSkills: CandidateSkillView[];
    weakSkills: CandidateSkillView[];
    unverifiedSkills: CandidateSkillView[];
  };
  projects: ResumeProjectView[];
  technicalClaims: TechnicalClaimView[];
  potentialDeepDivePoints: string[];
  jobRequirements: JobRequirementView[];
  interviewFocusAreas: string[];
}

export const INTERVIEW_STATUSES = [
  "PENDING",
  "RUNNING",
  "WAITING_ANSWER",
  "EVALUATING",
  "FOLLOW_UP",
  "COMPLETED",
  "CANCELLED",
  "FAILED",
] as const;

export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export const INTERVIEW_MODES = [
  "COMPREHENSIVE",
  "FUNDAMENTALS",
  "PROJECT_DEEP_DIVE",
] as const;

export type InterviewMode = (typeof INTERVIEW_MODES)[number];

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
  config: unknown;
  currentTurnNumber: number;
  version: number;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
