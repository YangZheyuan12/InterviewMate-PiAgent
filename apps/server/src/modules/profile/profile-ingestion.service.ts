import { createHash } from "node:crypto";
import { basename, extname } from "node:path";
import type { Prisma } from "../../generated/prisma/client.js";
import { extractResumeText, assertPdfUpload } from "./pdf-resume-parser.js";
import type { ProfileDocumentAnalyzer } from "./profile-analyzer.js";
import { ProfileDomainError } from "./profile.errors.js";
import { ProfileRepository } from "./profile.repository.js";
import {
  JobAnalysisSchema,
  ResumeAnalysisSchema,
  type CreateJobRequest,
} from "./profile.schemas.js";
import { ResumeFileStorage } from "./resume-file-storage.js";

export interface IngestResumeInput {
  userId: string;
  title?: string;
  originalFileName: string;
  mimeType: string;
  buffer: Buffer;
}

function modelOutputError(kind: "resume" | "job", cause: unknown): ProfileDomainError {
  return new ProfileDomainError(
    "INVALID_ANALYSIS_OUTPUT",
    `Pi Agent returned an invalid ${kind} analysis`,
    502,
    { cause },
  );
}

function safeOriginalFileName(value: string): string {
  const name = basename(value).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (name || "resume.pdf").slice(0, 255);
}

function defaultResumeTitle(fileName: string): string {
  const extension = extname(fileName);
  return basename(fileName, extension).trim().slice(0, 200) || "Resume";
}

export class ProfileIngestionService {
  constructor(
    private readonly repository: ProfileRepository,
    private readonly analyzer: ProfileDocumentAnalyzer,
    private readonly fileStorage: ResumeFileStorage,
  ) {}

  async ingestResume(input: IngestResumeInput) {
    const user = await this.repository.findUserById(input.userId);
    if (!user) {
      throw new ProfileDomainError("USER_NOT_FOUND", "User was not found", 404);
    }

    const originalFileName = safeOriginalFileName(input.originalFileName);
    assertPdfUpload(input.buffer, input.mimeType, originalFileName);
    const extraction = await extractResumeText(input.buffer);

    let rawAnalysis: unknown;
    try {
      rawAnalysis = await this.analyzer.analyzeResume({ pages: extraction.pages });
    } catch (error: unknown) {
      if (error instanceof ProfileDomainError) {
        throw error;
      }
      throw new ProfileDomainError(
        "ANALYSIS_FAILED",
        "Pi Agent could not analyze the resume",
        502,
        { cause: error },
      );
    }

    const analysisResult = ResumeAnalysisSchema.safeParse(rawAnalysis);
    if (!analysisResult.success) {
      throw modelOutputError("resume", analysisResult.error);
    }

    const stored = await this.fileStorage.save(input.userId, input.buffer);
    try {
      const resume = await this.repository.createResume({
        userId: input.userId,
        title: input.title ?? defaultResumeTitle(originalFileName),
        originalFileName,
        mimeType: input.mimeType,
        storagePath: stored.storagePath,
        contentHash: createHash("sha256").update(input.buffer).digest("hex"),
        rawText: extraction.text,
        parsedData: analysisResult.data as Prisma.InputJsonValue,
      });

      return {
        resume: {
          id: resume.id,
          userId: resume.userId,
          title: resume.title,
          originalFileName: resume.originalFileName,
          mimeType: resume.mimeType,
          contentHash: resume.contentHash,
          createdAt: resume.createdAt,
          updatedAt: resume.updatedAt,
        },
        extraction: {
          pageCount: extraction.pageCount,
          characterCount: extraction.text.length,
        },
        analysis: analysisResult.data,
      };
    } catch (error: unknown) {
      await this.fileStorage.remove(stored.absolutePath);
      throw error;
    }
  }

  async createJob(input: CreateJobRequest) {
    const user = await this.repository.findUserById(input.userId);
    if (!user) {
      throw new ProfileDomainError("USER_NOT_FOUND", "User was not found", 404);
    }

    let rawAnalysis: unknown;
    try {
      rawAnalysis = await this.analyzer.analyzeJob({
        title: input.title,
        direction: input.direction,
        description: input.description,
        ...(input.company === undefined ? {} : { company: input.company }),
      });
    } catch (error: unknown) {
      if (error instanceof ProfileDomainError) {
        throw error;
      }
      throw new ProfileDomainError(
        "ANALYSIS_FAILED",
        "Pi Agent could not analyze the job description",
        502,
        { cause: error },
      );
    }

    const analysisResult = JobAnalysisSchema.safeParse(rawAnalysis);
    if (!analysisResult.success) {
      throw modelOutputError("job", analysisResult.error);
    }

    const job = await this.repository.createJob({
      userId: input.userId,
      title: input.title,
      direction: input.direction,
      description: input.description,
      ...(input.company === undefined ? {} : { company: input.company }),
      parsedData: analysisResult.data as Prisma.InputJsonValue,
    });

    return {
      job: {
        id: job.id,
        userId: job.userId,
        title: job.title,
        company: job.company,
        direction: job.direction,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
      },
      analysis: analysisResult.data,
    };
  }
}
