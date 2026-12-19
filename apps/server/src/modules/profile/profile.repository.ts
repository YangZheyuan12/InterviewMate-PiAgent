import type { PrismaClient } from "../../infrastructure/database/index.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const CANDIDATE_SKILL_STATUSES = [
  "CLAIMED",
  "VERIFIED",
  "WEAK",
  "UNVERIFIED",
] as const;

export type CandidateSkillStatus =
  (typeof CANDIDATE_SKILL_STATUSES)[number];

export interface CreateUserInput {
  email: string;
  displayName?: string;
}

export interface UpdateUserInput {
  email?: string;
  displayName?: string | null;
}

export interface CreateResumeInput {
  userId: string;
  title: string;
  originalFileName: string;
  mimeType?: string;
  storagePath?: string;
  contentHash?: string;
  rawText?: string;
  parsedData?: Prisma.InputJsonValue;
}

export interface CreateJobInput {
  userId: string;
  title: string;
  company?: string;
  direction: string;
  description: string;
  parsedData?: Prisma.InputJsonValue;
}

export interface UpsertCandidateSkillInput {
  userId: string;
  name: string;
  category?: string;
  status?: CandidateSkillStatus;
  confidence?: number;
  source?: string;
  evidence?: Prisma.InputJsonValue;
}

export interface UpdateProfileAnalysesInput {
  userId: string;
  resume?: { id: string; parsedData: Prisma.InputJsonValue };
  job?: { id: string; parsedData: Prisma.InputJsonValue };
}

function normalizeSkillName(name: string): string {
  return name.trim().toLocaleLowerCase("en-US");
}

export class ProfileRepository {
  constructor(private readonly database: PrismaClient) {}

  createUser(input: CreateUserInput) {
    return this.database.user.create({
      data: {
        email: input.email,
        ...(input.displayName === undefined
          ? {}
          : { displayName: input.displayName }),
      },
    });
  }

  findUserById(userId: string) {
    return this.database.user.findUnique({ where: { id: userId } });
  }

  findUserByEmail(email: string) {
    return this.database.user.findUnique({ where: { email } });
  }

  findLatestResume(userId: string) {
    return this.database.resume.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
  }

  findResumeById(userId: string, resumeId: string) {
    return this.database.resume.findFirst({
      where: { id: resumeId, userId },
    });
  }

  findLatestJob(userId: string) {
    return this.database.job.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
  }

  findJobById(userId: string, jobId: string) {
    return this.database.job.findFirst({
      where: { id: jobId, userId },
    });
  }

  findSkillsByUserId(userId: string) {
    return this.database.candidateSkill.findMany({
      where: { userId },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });
  }

  updateUser(userId: string, input: UpdateUserInput) {
    return this.database.user.update({
      where: { id: userId },
      data: {
        ...(input.email === undefined ? {} : { email: input.email }),
        ...(input.displayName === undefined
          ? {}
          : { displayName: input.displayName }),
      },
    });
  }

  deleteUser(userId: string) {
    return this.database.user.delete({ where: { id: userId } });
  }

  createResume(input: CreateResumeInput) {
    return this.database.resume.create({
      data: {
        userId: input.userId,
        title: input.title,
        originalFileName: input.originalFileName,
        ...(input.mimeType === undefined ? {} : { mimeType: input.mimeType }),
        ...(input.storagePath === undefined
          ? {}
          : { storagePath: input.storagePath }),
        ...(input.contentHash === undefined
          ? {}
          : { contentHash: input.contentHash }),
        ...(input.rawText === undefined ? {} : { rawText: input.rawText }),
        ...(input.parsedData === undefined
          ? {}
          : { parsedData: input.parsedData }),
      },
    });
  }

  createJob(input: CreateJobInput) {
    return this.database.job.create({
      data: {
        userId: input.userId,
        title: input.title,
        direction: input.direction,
        description: input.description,
        ...(input.company === undefined ? {} : { company: input.company }),
        ...(input.parsedData === undefined
          ? {}
          : { parsedData: input.parsedData }),
      },
    });
  }

  updateResumeAnalysis(
    userId: string,
    resumeId: string,
    parsedData: Prisma.InputJsonValue,
  ) {
    return this.database.resume.update({
      where: { id: resumeId, userId },
      data: { parsedData },
    });
  }

  updateJobAnalysis(
    userId: string,
    jobId: string,
    parsedData: Prisma.InputJsonValue,
  ) {
    return this.database.job.update({
      where: { id: jobId, userId },
      data: { parsedData },
    });
  }

  updateProfileAnalyses(input: UpdateProfileAnalysesInput) {
    return this.database.$transaction(async (transaction) => {
      if (input.resume) {
        await transaction.resume.update({
          where: { id: input.resume.id, userId: input.userId },
          data: { parsedData: input.resume.parsedData },
        });
      }
      if (input.job) {
        await transaction.job.update({
          where: { id: input.job.id, userId: input.userId },
          data: { parsedData: input.job.parsedData },
        });
      }
    });
  }

  upsertCandidateSkill(input: UpsertCandidateSkillInput) {
    const normalizedName = normalizeSkillName(input.name);
    const status = input.status ?? "UNVERIFIED";
    const optionalData = {
      ...(input.category === undefined ? {} : { category: input.category }),
      ...(input.confidence === undefined
        ? {}
        : { confidence: input.confidence }),
      ...(input.source === undefined ? {} : { source: input.source }),
      ...(input.evidence === undefined ? {} : { evidence: input.evidence }),
    };

    return this.database.candidateSkill.upsert({
      where: {
        userId_normalizedName: {
          userId: input.userId,
          normalizedName,
        },
      },
      create: {
        userId: input.userId,
        name: input.name.trim(),
        normalizedName,
        status,
        ...optionalData,
      },
      update: {
        name: input.name.trim(),
        status,
        ...optionalData,
      },
    });
  }

  getCandidateProfile(userId: string) {
    return this.database.user.findUnique({
      where: { id: userId },
      include: {
        resumes: { orderBy: { createdAt: "desc" } },
        jobs: { orderBy: { createdAt: "desc" } },
        skills: { orderBy: [{ status: "asc" }, { name: "asc" }] },
        agentSessions: { orderBy: { startedAt: "desc" } },
      },
    });
  }
}
