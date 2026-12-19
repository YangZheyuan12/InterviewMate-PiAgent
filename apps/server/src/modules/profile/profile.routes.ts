import multipart from "@fastify/multipart";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import { MAX_RESUME_BYTES } from "./pdf-resume-parser.js";
import { ProfileDomainError } from "./profile.errors.js";
import { ProfileIngestionService } from "./profile-ingestion.service.js";
import {
  CandidateIdentitySchema,
  CandidateProfileQuerySchema,
  CreateJobRequestSchema,
  ReanalyzeProfileRequestSchema,
  ResumeUploadFieldsSchema,
} from "./profile.schemas.js";
import { CandidateProfileService } from "./candidate-profile.service.js";
import { safeErrorForLog } from "../../utils/safe-error-log.js";

interface UploadedResume {
  buffer: Buffer;
  filename: string;
  mimetype: string;
}

function isStatusError(error: unknown): error is { statusCode: number } {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  );
}

function sendProfileError(error: unknown, reply: FastifyReply) {
  if (error instanceof ProfileDomainError) {
    return reply.code(error.statusCode).send({
      error: { code: error.code, message: error.message },
    });
  }
  if (error instanceof ZodError) {
    return reply.code(400).send({
      error: {
        code: "INVALID_REQUEST",
        message: "Request data is invalid",
        issues: error.issues,
      },
    });
  }
  if (isStatusError(error) && error.statusCode === 413) {
    return reply.code(413).send({
      error: {
        code: "UPLOAD_TOO_LARGE",
        message: `Resume PDF must not exceed ${MAX_RESUME_BYTES} bytes`,
      },
    });
  }

  reply.log.error({ error: safeErrorForLog(error) }, "Profile request failed");
  return reply.code(500).send({
    error: { code: "INTERNAL_ERROR", message: "Profile request failed" },
  });
}

export function registerProfileRoutes(
  app: FastifyInstance,
  ingestionService: ProfileIngestionService,
  profileService: CandidateProfileService,
): void {
  app.register(async (profileApi) => {
    await profileApi.register(multipart, {
      throwFileSizeLimit: true,
      limits: {
        files: 1,
        fields: 2,
        parts: 3,
        fieldNameSize: 100,
        fieldSize: 1_000,
        fileSize: MAX_RESUME_BYTES,
      },
    });

    profileApi.post("/api/profile/resume", async (request, reply) => {
      try {
        if (!request.isMultipart()) {
          throw new ProfileDomainError(
            "MULTIPART_REQUIRED",
            "Resume upload must use multipart/form-data",
            415,
          );
        }

        const fields: Record<string, string> = {};
        let uploadedResume: UploadedResume | undefined;
        for await (const part of request.parts()) {
          if (part.type === "file") {
            const buffer = await part.toBuffer();
            if (part.fieldname !== "file" || uploadedResume) {
              throw new ProfileDomainError(
                "INVALID_FILE_FIELD",
                "Exactly one PDF must be uploaded in the file field",
                400,
              );
            }
            uploadedResume = {
              buffer,
              filename: part.filename,
              mimetype: part.mimetype,
            };
          } else {
            fields[part.fieldname] = String(part.value);
          }
        }

        if (!uploadedResume) {
          throw new ProfileDomainError(
            "FILE_REQUIRED",
            "A resume PDF is required",
            400,
          );
        }

        const parsedFields = ResumeUploadFieldsSchema.parse(fields);
        const result = await ingestionService.ingestResume({
          userId: parsedFields.userId,
          ...(parsedFields.title === undefined ? {} : { title: parsedFields.title }),
          originalFileName: uploadedResume.filename,
          mimeType: uploadedResume.mimetype,
          buffer: uploadedResume.buffer,
        });
        return reply.code(201).send(result);
      } catch (error: unknown) {
        return sendProfileError(error, reply);
      }
    });

    profileApi.post("/api/jobs", async (request, reply) => {
      try {
        const input = CreateJobRequestSchema.parse(request.body);
        const result = await ingestionService.createJob(input);
        return reply.code(201).send(result);
      } catch (error: unknown) {
        return sendProfileError(error, reply);
      }
    });

    profileApi.post("/api/profile/users", async (request, reply) => {
      try {
        const input = CandidateIdentitySchema.parse(request.body);
        const user = await profileService.ensureCandidate(input);
        return reply.code(200).send({ user });
      } catch (error: unknown) {
        return sendProfileError(error, reply);
      }
    });

    profileApi.get("/api/profile", async (request, reply) => {
      try {
        const query = CandidateProfileQuerySchema.parse(request.query);
        const profile = await profileService.getProfile(query);
        return reply.send(profile);
      } catch (error: unknown) {
        return sendProfileError(error, reply);
      }
    });

    profileApi.post("/api/profile/analyze", async (request, reply) => {
      try {
        const input = ReanalyzeProfileRequestSchema.parse(request.body);
        const profile = await profileService.reanalyzeProfile(input);
        return reply.send(profile);
      } catch (error: unknown) {
        return sendProfileError(error, reply);
      }
    });
  });
}
