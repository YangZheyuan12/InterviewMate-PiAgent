import { apiRequest } from "./client";

export interface KnowledgeDocumentView {
  id: string;
  name: string;
  originalFileName: string;
  mimeType: string;
  pageCount: number | null;
  chunkCount: number;
  createdAt: string;
}

export interface KnowledgeSearchResult {
  chunkId: string;
  documentId: string;
  documentName: string;
  sectionTitle: string | null;
  sourceLocation: string;
  excerpt: string;
  score: number;
}

export interface KnowledgeImportResult {
  document: Omit<KnowledgeDocumentView, "chunkCount">;
  indexing: { chunkCount: number; characterCount: number };
}

export function listKnowledgeDocuments(
  userId: string,
): Promise<{ documents: KnowledgeDocumentView[] }> {
  const query = new URLSearchParams({ userId });
  return apiRequest(`/api/knowledge/documents?${query.toString()}`);
}

export function searchKnowledge(
  userId: string,
  searchQuery: string,
  limit = 12,
): Promise<{ query: string; results: KnowledgeSearchResult[] }> {
  const query = new URLSearchParams({
    userId,
    query: searchQuery,
    limit: String(limit),
  });
  return apiRequest(`/api/knowledge?${query.toString()}`);
}

export function importKnowledgeDocument(
  userId: string,
  file: File,
  name?: string,
): Promise<KnowledgeImportResult> {
  const body = new FormData();
  body.set("userId", userId);
  if (name?.trim()) body.set("name", name.trim());
  body.set("file", file);
  return apiRequest("/api/knowledge", { method: "POST", body });
}
