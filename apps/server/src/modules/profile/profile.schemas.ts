import { z } from "zod";

const boundedText = (label: string, maximum: number) =>
  z.string().trim().min(1, `${label} is required`).max(maximum);

export const JobDirectionSchema = z.enum([
  "FRONTEND_INTERN",
  "BACKEND_INTERN",
  "AI_AGENT_INTERN",
]);

export const ResumeProjectSchema = z.strictObject({
  name: boundedText("Project name", 200),
  summary: boundedText("Project summary", 2_000),
  technologies: z.array(boundedText("Technology", 100)).max(50),
  highlights: z.array(boundedText("Project highlight", 500)).max(30),
  deepDivePoints: z.array(boundedText("Deep-dive point", 500)).max(30),
});

export const TechnicalClaimSchema = z.strictObject({
  skill: boundedText("Claimed skill", 100),
  claim: boundedText("Technical claim", 500),
  evidence: boundedText("Claim evidence", 1_000),
});

export const ResumeAnalysisSchema = z.strictObject({
  technicalStack: z.array(boundedText("Technical stack item", 100)).max(100),
  projects: z.array(ResumeProjectSchema).max(30),
  technicalClaims: z.array(TechnicalClaimSchema).max(100),
  potentialDeepDivePoints: z
    .array(boundedText("Potential deep-dive point", 500))
    .max(100),
});

export const JobRequirementSchema = z.strictObject({
  skill: boundedText("Required skill", 100),
  description: boundedText("Requirement description", 1_000),
  required: z.boolean(),
});

export const JobAnalysisSchema = z.strictObject({
  responsibilities: z
    .array(boundedText("Job responsibility", 1_000))
    .max(50),
  requirements: z.array(JobRequirementSchema).max(100),
  preferredSkills: z.array(boundedText("Preferred skill", 100)).max(100),
  interviewFocusAreas: z
    .array(boundedText("Interview focus area", 500))
    .max(50),
});

export const ResumeUploadFieldsSchema = z.strictObject({
  userId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  title: z.string().trim().min(1).max(200).optional(),
});

export const CreateJobRequestSchema = z.strictObject({
  userId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  title: boundedText("Job title", 200),
  company: z.string().trim().min(1).max(200).optional(),
  direction: JobDirectionSchema,
  description: boundedText("Job description", 50_000),
});

export const CandidateIdentitySchema = z.strictObject({
  email: z.email().max(320),
  displayName: z.string().trim().min(1).max(100).optional(),
});

export const CandidateProfileQuerySchema = z.strictObject({
  userId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  resumeId: z.string().trim().min(1).max(128).optional(),
  jobId: z.string().trim().min(1).max(128).optional(),
});

export const ReanalyzeProfileRequestSchema = CandidateProfileQuerySchema.refine(
  (value) => value.resumeId !== undefined || value.jobId !== undefined,
  { message: "At least one of resumeId or jobId is required" },
);

export type ResumeAnalysis = z.infer<typeof ResumeAnalysisSchema>;
export type JobAnalysis = z.infer<typeof JobAnalysisSchema>;
export type CreateJobRequest = z.infer<typeof CreateJobRequestSchema>;
export type CandidateIdentity = z.infer<typeof CandidateIdentitySchema>;
export type CandidateProfileQuery = z.infer<typeof CandidateProfileQuerySchema>;
export type ReanalyzeProfileRequest = z.infer<
  typeof ReanalyzeProfileRequestSchema
>;
