-- CreateTable
CREATE TABLE "KnowledgeGap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "interviewTurnId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KnowledgeGap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeGap_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeGap_interviewTurnId_fkey" FOREIGN KEY ("interviewTurnId") REFERENCES "InterviewTurn" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeGap_type_check" CHECK ("type" IN ('MISCONCEPTION', 'MISSING_KNOWLEDGE', 'INSUFFICIENT_DEPTH', 'EXPRESSION')),
    CONSTRAINT "KnowledgeGap_severity_check" CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH')),
    CONSTRAINT "KnowledgeGap_status_check" CHECK ("status" IN ('OPEN', 'RESOLVED'))
);

-- CreateTable
CREATE TABLE "KnowledgeGapNode" (
    "knowledgeGapId" TEXT NOT NULL,
    "knowledgeNodeId" TEXT NOT NULL,
    "relevance" REAL NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("knowledgeGapId", "knowledgeNodeId"),
    CONSTRAINT "KnowledgeGapNode_knowledgeGapId_fkey" FOREIGN KEY ("knowledgeGapId") REFERENCES "KnowledgeGap" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeGapNode_knowledgeNodeId_fkey" FOREIGN KEY ("knowledgeNodeId") REFERENCES "KnowledgeNode" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "KnowledgeGap_userId_status_createdAt_idx" ON "KnowledgeGap"("userId", "status", "createdAt");
CREATE INDEX "KnowledgeGap_interviewId_createdAt_idx" ON "KnowledgeGap"("interviewId", "createdAt");
CREATE INDEX "KnowledgeGap_interviewTurnId_type_idx" ON "KnowledgeGap"("interviewTurnId", "type");
CREATE INDEX "KnowledgeGapNode_knowledgeNodeId_knowledgeGapId_idx" ON "KnowledgeGapNode"("knowledgeNodeId", "knowledgeGapId");
