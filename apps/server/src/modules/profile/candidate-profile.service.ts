import type {
  CandidateProfileResponse,
  CandidateSkillStatus as SharedCandidateSkillStatus,
  CandidateSkillView,
  JobDirection,
} from "@interview-mate/shared";
import type {
  CandidateSkill,
  Prisma,
} from "../../generated/prisma/client.js";
import type { ProfileDocumentAnalyzer } from "./profile-analyzer.js";
import { ProfileDomainError } from "./profile.errors.js";
import { ProfileRepository } from "./profile.repository.js";
import {
  JobAnalysisSchema,
  JobDirectionSchema,
  ResumeAnalysisSchema,
  type CandidateIdentity,
  type CandidateProfileQuery,
  type JobAnalysis,
  type ReanalyzeProfileRequest,
  type ResumeAnalysis,
} from "./profile.schemas.js";

interface ProfileSkillEvidence {
  resume: Array<{
    resumeId: string;
    kind: "stack" | "claim" | "project";
    evidence: string;
  }>;
  job: Array<{
    jobId: string;
    required: boolean;
    evidence: string;
  }>;
}

interface PlannedSkill {
  name: string;
  status: "CLAIMED" | "UNVERIFIED";
  category: string;
  evidence: ProfileSkillEvidence;
}

function normalizedSkillName(name: string): string {
  return name.trim().toLocaleLowerCase("en-US");
}

function inferSkillCategory(name: string): string {
  const normalized = normalizedSkillName(name);
  if (/react|vue|angular|javascript|typescript|html|css|frontend/.test(normalized)) {
    return "frontend";
  }
  if (/node|java|spring|go|rust|c\+\+|backend|api|fastify|express/.test(normalized)) {
    return "backend";
  }
  if (/agent|llm|rag|prompt|langchain|python|machine learning|pytorch/.test(normalized)) {
    return "ai-agent";
  }
  if (/sql|sqlite|mysql|postgres|mongodb|database/.test(normalized)) {
    return "database";
  }
  if (/docker|kubernetes|git|linux|ci\/cd|cloud/.test(normalized)) {
    return "tooling";
  }
  return "general";
}

function protectedStatus(status: string): status is "VERIFIED" | "WEAK" {
  return status === "VERIFIED" || status === "WEAK";
}

function asSharedStatus(status: string): SharedCandidateSkillStatus {
  if (
    status === "CLAIMED" ||
    status === "VERIFIED" ||
    status === "WEAK" ||
    status === "UNVERIFIED"
  ) {
    return status;
  }
  return "UNVERIFIED";
}

function candidateSkillView(skill: CandidateSkill): CandidateSkillView {
  return {
    id: skill.id,
    name: skill.name,
    category: skill.category,
    status: asSharedStatus(skill.status),
    confidence: skill.confidence,
    source: skill.source,
    evidence: skill.evidence,
  };
}

function sourceAnalysis<T>(
  value: unknown,
  sourceLabel: string,
  parser: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
): T {
  if (value === null || value === undefined) {
    throw new ProfileDomainError(
      "PROFILE_SOURCE_NOT_ANALYZED",
      `${sourceLabel} has not been analyzed yet`,
      409,
    );
  }
  const result = parser.safeParse(value);
  if (!result.success) {
    throw new ProfileDomainError(
      "PROFILE_SOURCE_INVALID",
      `${sourceLabel} contains invalid structured analysis data`,
      409,
    );
  }
  return result.data;
}

function storedResumePages(rawText: string) {
  const chunks = rawText.split(/\n\n(?=\[Page \d+\]\n)/);
  const pages = chunks.map((chunk, index) => {
    const match = /^\[Page (\d+)\]\n([\s\S]*)$/.exec(chunk);
    return {
      pageNumber: match ? Number.parseInt(match[1] ?? `${index + 1}`, 10) : index + 1,
      text: match?.[2] ?? chunk,
    };
  });
  return pages.length > 0 ? pages : [{ pageNumber: 1, text: rawText }];
}

export class CandidateProfileService {
  constructor(
    private readonly repository: ProfileRepository,
    private readonly analyzer: ProfileDocumentAnalyzer,
  ) {}

  async ensureCandidate(input: CandidateIdentity) {
    const existing = await this.repository.findUserByEmail(input.email);
    if (existing) {
      if (
        input.displayName !== undefined &&
        input.displayName !== existing.displayName
      ) {
        return this.repository.updateUser(existing.id, {
          displayName: input.displayName,
        });
      }
      return existing;
    }
    return this.repository.createUser({
      email: input.email,
      ...(input.displayName === undefined
        ? {}
        : { displayName: input.displayName }),
    });
  }

  async getProfile(
    query: CandidateProfileQuery,
    options: { selectLatestSources?: boolean } = {},
  ): Promise<CandidateProfileResponse> {
    const user = await this.repository.findUserById(query.userId);
    if (!user) {
      throw new ProfileDomainError("USER_NOT_FOUND", "User was not found", 404);
    }

    const [resume, job] = await Promise.all([
      query.resumeId
        ? this.repository.findResumeById(query.userId, query.resumeId)
        : options.selectLatestSources === false
          ? undefined
          : this.repository.findLatestResume(query.userId),
      query.jobId
        ? this.repository.findJobById(query.userId, query.jobId)
        : options.selectLatestSources === false
          ? undefined
          : this.repository.findLatestJob(query.userId),
    ]);
    if (query.resumeId && !resume) {
      throw new ProfileDomainError("RESUME_NOT_FOUND", "Resume was not found", 404);
    }
    if (query.jobId && !job) {
      throw new ProfileDomainError("JOB_NOT_FOUND", "Job was not found", 404);
    }

    const resumeAnalysis = resume
      ? sourceAnalysis<ResumeAnalysis>(
          resume.parsedData,
          "Resume",
          ResumeAnalysisSchema,
        )
      : undefined;
    const jobAnalysis = job
      ? sourceAnalysis<JobAnalysis>(job.parsedData, "Job", JobAnalysisSchema)
      : undefined;
    const targetDirection = job
      ? this.parseDirection(job.direction)
      : null;

    const relevantSkillNames = await this.synchronizeSkills(
      query.userId,
      resume ? { id: resume.id, analysis: resumeAnalysis! } : undefined,
      job ? { id: job.id, analysis: jobAnalysis! } : undefined,
    );
    const skills = await this.repository.findSkillsByUserId(query.userId);

    return {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
      },
      targetDirection,
      sources: {
        resume: resume
          ? {
              id: resume.id,
              title: resume.title,
              originalFileName: resume.originalFileName,
              updatedAt: resume.updatedAt.toISOString(),
            }
          : null,
        job: job
          ? {
              id: job.id,
              title: job.title,
              company: job.company,
              direction: targetDirection!,
              updatedAt: job.updatedAt.toISOString(),
            }
          : null,
      },
      skills: {
        claimedSkills: skills
          .filter(
            (skill) =>
              skill.status === "CLAIMED" &&
              relevantSkillNames.has(skill.normalizedName),
          )
          .map(candidateSkillView),
        verifiedSkills: skills
          .filter((skill) => skill.status === "VERIFIED")
          .map(candidateSkillView),
        weakSkills: skills
          .filter((skill) => skill.status === "WEAK")
          .map(candidateSkillView),
        unverifiedSkills: skills
          .filter(
            (skill) =>
              skill.status === "UNVERIFIED" &&
              relevantSkillNames.has(skill.normalizedName),
          )
          .map(candidateSkillView),
      },
      projects: resumeAnalysis?.projects ?? [],
      technicalClaims: resumeAnalysis?.technicalClaims ?? [],
      potentialDeepDivePoints: resumeAnalysis?.potentialDeepDivePoints ?? [],
      jobRequirements: jobAnalysis?.requirements ?? [],
      interviewFocusAreas: jobAnalysis?.interviewFocusAreas ?? [],
    };
  }

  async reanalyzeProfile(
    input: ReanalyzeProfileRequest,
  ): Promise<CandidateProfileResponse> {
    const user = await this.repository.findUserById(input.userId);
    if (!user) {
      throw new ProfileDomainError("USER_NOT_FOUND", "User was not found", 404);
    }

    const resume = input.resumeId
      ? await this.repository.findResumeById(input.userId, input.resumeId)
      : undefined;
    const job = input.jobId
      ? await this.repository.findJobById(input.userId, input.jobId)
      : undefined;
    if (input.resumeId && !resume) {
      throw new ProfileDomainError("RESUME_NOT_FOUND", "Resume was not found", 404);
    }
    if (input.jobId && !job) {
      throw new ProfileDomainError("JOB_NOT_FOUND", "Job was not found", 404);
    }
    if (resume && !resume.rawText) {
      throw new ProfileDomainError(
        "RESUME_TEXT_NOT_FOUND",
        "Resume text is unavailable for reanalysis",
        409,
      );
    }

    let resumeAnalysis: ResumeAnalysis | undefined;
    let jobAnalysis: JobAnalysis | undefined;
    if (resume?.rawText) {
      const raw = await this.analyzer.analyzeResume({
        pages: storedResumePages(resume.rawText),
      });
      const parsed = ResumeAnalysisSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ProfileDomainError(
          "INVALID_ANALYSIS_OUTPUT",
          "Pi Agent returned an invalid resume analysis",
          502,
          { cause: parsed.error },
        );
      }
      resumeAnalysis = parsed.data;
    }
    if (job) {
      const raw = await this.analyzer.analyzeJob({
        title: job.title,
        direction: job.direction,
        description: job.description,
        ...(job.company === null ? {} : { company: job.company }),
      });
      const parsed = JobAnalysisSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ProfileDomainError(
          "INVALID_ANALYSIS_OUTPUT",
          "Pi Agent returned an invalid job analysis",
          502,
          { cause: parsed.error },
        );
      }
      jobAnalysis = parsed.data;
    }

    await this.repository.updateProfileAnalyses({
      userId: input.userId,
      ...(resume && resumeAnalysis
        ? {
            resume: {
              id: resume.id,
              parsedData: resumeAnalysis as Prisma.InputJsonValue,
            },
          }
        : {}),
      ...(job && jobAnalysis
        ? {
            job: {
              id: job.id,
              parsedData: jobAnalysis as Prisma.InputJsonValue,
            },
          }
        : {}),
    });

    return this.getProfile(input);
  }

  private parseDirection(value: string): JobDirection {
    const result = JobDirectionSchema.safeParse(value);
    if (!result.success) {
      throw new ProfileDomainError(
        "PROFILE_SOURCE_INVALID",
        "Job contains an invalid target direction",
        409,
      );
    }
    return result.data;
  }

  private async synchronizeSkills(
    userId: string,
    resume?: { id: string; analysis: ResumeAnalysis },
    job?: { id: string; analysis: JobAnalysis },
  ): Promise<Set<string>> {
    const planned = new Map<string, PlannedSkill>();
    const getSkill = (name: string, status: "CLAIMED" | "UNVERIFIED") => {
      const key = normalizedSkillName(name);
      const current = planned.get(key);
      if (current) {
        if (status === "CLAIMED") {
          current.status = "CLAIMED";
        }
        return current;
      }
      const created: PlannedSkill = {
        name: name.trim(),
        status,
        category: inferSkillCategory(name),
        evidence: { resume: [], job: [] },
      };
      planned.set(key, created);
      return created;
    };

    if (resume) {
      for (const skill of resume.analysis.technicalStack) {
        getSkill(skill, "CLAIMED").evidence.resume.push({
          resumeId: resume.id,
          kind: "stack",
          evidence: "Listed in the resume technical stack",
        });
      }
      for (const claim of resume.analysis.technicalClaims) {
        getSkill(claim.skill, "CLAIMED").evidence.resume.push({
          resumeId: resume.id,
          kind: "claim",
          evidence: claim.evidence,
        });
      }
      for (const project of resume.analysis.projects) {
        for (const technology of project.technologies) {
          getSkill(technology, "CLAIMED").evidence.resume.push({
            resumeId: resume.id,
            kind: "project",
            evidence: `${project.name}: ${project.summary}`,
          });
        }
      }
    }

    if (job) {
      for (const requirement of job.analysis.requirements) {
        getSkill(requirement.skill, "UNVERIFIED").evidence.job.push({
          jobId: job.id,
          required: requirement.required,
          evidence: requirement.description,
        });
      }
      for (const skill of job.analysis.preferredSkills) {
        getSkill(skill, "UNVERIFIED").evidence.job.push({
          jobId: job.id,
          required: false,
          evidence: "Listed as a preferred skill",
        });
      }
    }

    const existing = await this.repository.findSkillsByUserId(userId);
    const existingByName = new Map(
      existing.map((skill) => [skill.normalizedName, skill]),
    );
    for (const [key, skill] of planned) {
      const previous = existingByName.get(key);
      const status = previous && protectedStatus(previous.status)
        ? previous.status
        : skill.status;
      const assessmentEvidence =
        previous && protectedStatus(previous.status)
          ? previous.evidence
          : undefined;
      await this.repository.upsertCandidateSkill({
        userId,
        name: skill.name,
        status,
        category: skill.category,
        source:
          previous && protectedStatus(previous.status)
            ? previous.source ?? "interview"
            : skill.evidence.resume.length > 0 && skill.evidence.job.length > 0
              ? "resume+job"
              : skill.evidence.resume.length > 0
                ? "resume"
                : "job",
        evidence: {
          profileSources: skill.evidence,
          ...(assessmentEvidence === undefined || assessmentEvidence === null
            ? {}
            : { assessment: assessmentEvidence }),
        } as unknown as Prisma.InputJsonValue,
      });
    }
    return new Set(planned.keys());
  }
}
