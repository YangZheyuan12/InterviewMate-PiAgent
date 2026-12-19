-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "rawText" TEXT NOT NULL,
    "pageCount" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Document_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DocumentChunk" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "sectionTitle" TEXT,
    "sourceLocation" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeNode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "category" TEXT,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KnowledgeNode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeRelation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceNodeId" TEXT NOT NULL,
    "targetNodeId" TEXT NOT NULL,
    "relationType" TEXT NOT NULL,
    "weight" REAL NOT NULL DEFAULT 1,
    "metadata" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeRelation_sourceNodeId_fkey" FOREIGN KEY ("sourceNodeId") REFERENCES "KnowledgeNode" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeRelation_targetNodeId_fkey" FOREIGN KEY ("targetNodeId") REFERENCES "KnowledgeNode" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeRelation_no_self_link" CHECK ("sourceNodeId" <> "targetNodeId")
);

-- CreateIndex
CREATE INDEX "Document_userId_createdAt_idx" ON "Document"("userId", "createdAt");
CREATE INDEX "Document_userId_contentHash_idx" ON "Document"("userId", "contentHash");
CREATE UNIQUE INDEX "DocumentChunk_documentId_ordinal_key" ON "DocumentChunk"("documentId", "ordinal");
CREATE INDEX "DocumentChunk_documentId_sectionTitle_idx" ON "DocumentChunk"("documentId", "sectionTitle");
CREATE UNIQUE INDEX "KnowledgeNode_userId_normalizedName_key" ON "KnowledgeNode"("userId", "normalizedName");
CREATE INDEX "KnowledgeNode_userId_category_idx" ON "KnowledgeNode"("userId", "category");
CREATE UNIQUE INDEX "KnowledgeRelation_sourceNodeId_targetNodeId_relationType_key" ON "KnowledgeRelation"("sourceNodeId", "targetNodeId", "relationType");
CREATE INDEX "KnowledgeRelation_targetNodeId_relationType_idx" ON "KnowledgeRelation"("targetNodeId", "relationType");

-- SQLite FTS5 is maintained by database triggers so every write path stays indexed.
CREATE VIRTUAL TABLE "DocumentChunkFts" USING fts5(
    "content",
    "sectionTitle",
    "documentName" UNINDEXED,
    "documentId" UNINDEXED,
    "chunkId" UNINDEXED,
    "userId" UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER "DocumentChunk_fts_insert"
AFTER INSERT ON "DocumentChunk"
BEGIN
    INSERT INTO "DocumentChunkFts"(
        rowid, "content", "sectionTitle", "documentName", "documentId", "chunkId", "userId"
    )
    VALUES (
        NEW.rowid,
        NEW."content",
        COALESCE(NEW."sectionTitle", ''),
        (SELECT "name" FROM "Document" WHERE "id" = NEW."documentId"),
        NEW."documentId",
        NEW."id",
        (SELECT "userId" FROM "Document" WHERE "id" = NEW."documentId")
    );
END;

CREATE TRIGGER "DocumentChunk_fts_update"
AFTER UPDATE ON "DocumentChunk"
BEGIN
    DELETE FROM "DocumentChunkFts" WHERE rowid = OLD.rowid;
    INSERT INTO "DocumentChunkFts"(
        rowid, "content", "sectionTitle", "documentName", "documentId", "chunkId", "userId"
    )
    VALUES (
        NEW.rowid,
        NEW."content",
        COALESCE(NEW."sectionTitle", ''),
        (SELECT "name" FROM "Document" WHERE "id" = NEW."documentId"),
        NEW."documentId",
        NEW."id",
        (SELECT "userId" FROM "Document" WHERE "id" = NEW."documentId")
    );
END;

CREATE TRIGGER "DocumentChunk_fts_delete"
AFTER DELETE ON "DocumentChunk"
BEGIN
    DELETE FROM "DocumentChunkFts" WHERE rowid = OLD.rowid;
END;

CREATE TRIGGER "Document_fts_rename"
AFTER UPDATE OF "name" ON "Document"
BEGIN
    UPDATE "DocumentChunkFts"
    SET "documentName" = NEW."name"
    WHERE "documentId" = NEW."id";
END;
