-- CreateTable
CREATE TABLE "StudyPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "sourceInterviewId" TEXT NOT NULL,
    "piSessionId" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "durationDays" INTEGER NOT NULL,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyPlan_sourceInterviewId_fkey" FOREIGN KEY ("sourceInterviewId") REFERENCES "Interview" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyPlan_status_check" CHECK ("status" IN ('ACTIVE', 'COMPLETED')),
    CONSTRAINT "StudyPlan_durationDays_check" CHECK ("durationDays" BETWEEN 1 AND 30)
);

-- CreateTable
CREATE TABLE "StudyTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studyPlanId" TEXT NOT NULL,
    "knowledgeNodeId" TEXT NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "priority" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "estimatedMinutes" INTEGER NOT NULL,
    "resources" JSONB NOT NULL,
    "retestQuestion" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "retestScore" REAL,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudyTask_studyPlanId_fkey" FOREIGN KEY ("studyPlanId") REFERENCES "StudyPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyTask_knowledgeNodeId_fkey" FOREIGN KEY ("knowledgeNodeId") REFERENCES "KnowledgeNode" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StudyTask_priority_check" CHECK ("priority" IN ('HIGH', 'MEDIUM', 'LOW')),
    CONSTRAINT "StudyTask_status_check" CHECK ("status" IN ('TODO', 'IN_PROGRESS', 'COMPLETED')),
    CONSTRAINT "StudyTask_dayNumber_check" CHECK ("dayNumber" BETWEEN 1 AND 30),
    CONSTRAINT "StudyTask_position_check" CHECK ("position" >= 1),
    CONSTRAINT "StudyTask_estimatedMinutes_check" CHECK ("estimatedMinutes" BETWEEN 10 AND 240),
    CONSTRAINT "StudyTask_retestScore_check" CHECK ("retestScore" IS NULL OR "retestScore" BETWEEN 0 AND 100)
);

-- CreateTable
CREATE TABLE "StudyTaskGap" (
    "studyTaskId" TEXT NOT NULL,
    "knowledgeGapId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("studyTaskId", "knowledgeGapId"),
    CONSTRAINT "StudyTaskGap_studyTaskId_fkey" FOREIGN KEY ("studyTaskId") REFERENCES "StudyTask" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyTaskGap_knowledgeGapId_fkey" FOREIGN KEY ("knowledgeGapId") REFERENCES "KnowledgeGap" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "StudyPlan_sourceInterviewId_key" ON "StudyPlan"("sourceInterviewId");
CREATE INDEX "StudyPlan_userId_status_createdAt_idx" ON "StudyPlan"("userId", "status", "createdAt");
CREATE UNIQUE INDEX "StudyTask_studyPlanId_dayNumber_position_key" ON "StudyTask"("studyPlanId", "dayNumber", "position");
CREATE INDEX "StudyTask_studyPlanId_status_dayNumber_idx" ON "StudyTask"("studyPlanId", "status", "dayNumber");
CREATE INDEX "StudyTask_knowledgeNodeId_status_idx" ON "StudyTask"("knowledgeNodeId", "status");
CREATE INDEX "StudyTaskGap_knowledgeGapId_studyTaskId_idx" ON "StudyTaskGap"("knowledgeGapId", "studyTaskId");
