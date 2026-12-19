import multipart from "@fastify/multipart";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import {
  MAX_KNOWLEDGE_DOCUMENT_BYTES,
} from "./knowledge-document-parser.js";
import { KnowledgeDomainError } from "./knowledge.errors.js";
import {
  KnowledgeDocumentListQuerySchema,
  KnowledgeSearchQuerySchema,
  KnowledgeUploadFieldsSchema,
} from "./knowledge.schemas.js";
import { KnowledgeService } from "./knowledge.service.js";
import { safeErrorForLog } from "../../utils/safe-error-log.js";

interface UploadedKnowledgeDocument {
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

function sendKnowledgeError(error: unknown, reply: FastifyReply) {
  if (error instanceof KnowledgeDomainError) {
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
        message: `Knowledge document must not exceed ${MAX_KNOWLEDGE_DOCUMENT_BYTES} bytes`,
      },
    });
  }
  reply.log.error({ error: safeErrorForLog(error) }, "Knowledge request failed");
  return reply.code(500).send({
    error: { code: "INTERNAL_ERROR", message: "Knowledge request failed" },
  });
}

export function registerKnowledgeRoutes(
  app: FastifyInstance,
  service: KnowledgeService,
): void {
  app.register(async (knowledgeApi) => {
    await knowledgeApi.register(multipart, {
      throwFileSizeLimit: true,
      limits: {
        files: 1,
        fields: 2,
        parts: 3,
        fieldNameSize: 100,
        fieldSize: 1_000,
        fileSize: MAX_KNOWLEDGE_DOCUMENT_BYTES,
      },
    });

    knowledgeApi.post("/api/knowledge", async (request, reply) => {
      try {
        if (!request.isMultipart()) {
          throw new KnowledgeDomainError(
            "MULTIPART_REQUIRED",
            "Knowledge document upload must use multipart/form-data",
            415,
          );
        }
        const fields: Record<string, string> = {};
        let uploaded: UploadedKnowledgeDocument | undefined;
        for await (const part of request.parts()) {
          if (part.type === "file") {
            const buffer = await part.toBuffer();
            if (part.fieldname !== "file" || uploaded) {
              throw new KnowledgeDomainError(
                "INVALID_FILE_FIELD",
                "Exactly one document must be uploaded in the file field",
                400,
              );
            }
            uploaded = {
              buffer,
              filename: part.filename,
              mimetype: part.mimetype,
            };
          } else {
            fields[part.fieldname] = String(part.value);
          }
        }
        if (!uploaded) {
          throw new KnowledgeDomainError("FILE_REQUIRED", "A PDF or Markdown file is required", 400);
        }
        const parsedFields = KnowledgeUploadFieldsSchema.parse(fields);
        const result = await service.importDocument({
          userId: parsedFields.userId,
          ...(parsedFields.name === undefined ? {} : { name: parsedFields.name }),
          originalFileName: uploaded.filename,
          mimeType: uploaded.mimetype,
          buffer: uploaded.buffer,
        });
        return reply.code(201).send(result);
      } catch (error: unknown) {
        return sendKnowledgeError(error, reply);
      }
    });

    knowledgeApi.get("/api/knowledge", async (request, reply) => {
      try {
        const query = KnowledgeSearchQuerySchema.parse(request.query);
        return reply.send(await service.search(query.userId, query.query, query.limit));
      } catch (error: unknown) {
        return sendKnowledgeError(error, reply);
      }
    });

    knowledgeApi.get("/api/knowledge/documents", async (request, reply) => {
      try {
        const query = KnowledgeDocumentListQuerySchema.parse(request.query);
        return reply.send(await service.listDocuments(query.userId));
      } catch (error: unknown) {
        return sendKnowledgeError(error, reply);
      }
    });
  });
}
