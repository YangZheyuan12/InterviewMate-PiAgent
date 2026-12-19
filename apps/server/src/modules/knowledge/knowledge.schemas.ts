import { z } from "zod";

const userId = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);

export const KnowledgeUploadFieldsSchema = z.strictObject({
  userId,
  name: z.string().trim().min(1).max(200).optional(),
});

export const KnowledgeSearchQuerySchema = z.strictObject({
  userId,
  query: z.string().trim().min(2).max(200),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const KnowledgeDocumentListQuerySchema = z.strictObject({
  userId,
});

export type KnowledgeSearchQuery = z.infer<typeof KnowledgeSearchQuerySchema>;
