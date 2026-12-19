-- CreateTable
CREATE TABLE "Interview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "resumeId" TEXT,
    "jobId" TEXT,
    "agentSessionId" TEXT,
    "title" TEXT,
    "direction" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "config" JSONB,
    "currentTurnNumber" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "cancelledAt" DATETIME,
    "failedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Interview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Interview_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Interview_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Interview_agentSessionId_fkey" FOREIGN KEY ("agentSessionId") REFERENCES "AgentSession" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InterviewTurn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "interviewId" TEXT NOT NULL,
    "turnNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "questionType" TEXT,
    "knowledgeArea" TEXT,
    "question" TEXT,
    "answer" TEXT,
    "metadata" JSONB,
    "askedAt" DATETIME,
    "answeredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "InterviewTurn_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Evaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "interviewTurnId" TEXT NOT NULL,
    "correctness" REAL NOT NULL,
    "completeness" REAL NOT NULL,
    "depth" REAL NOT NULL,
    "expression" REAL NOT NULL,
    "missingPoints" JSONB NOT NULL,
    "misconceptions" JSONB NOT NULL,
    "expressionIssues" JSONB,
    "nextAction" TEXT NOT NULL,
    "nextQuestion" TEXT,
    "rawAnalysis" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Evaluation_interviewTurnId_fkey" FOREIGN KEY ("interviewTurnId") REFERENCES "InterviewTurn" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Interview_agentSessionId_key" ON "Interview"("agentSessionId");

-- CreateIndex
CREATE INDEX "Interview_userId_createdAt_idx" ON "Interview"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Interview_userId_status_idx" ON "Interview"("userId", "status");

-- CreateIndex
CREATE INDEX "Interview_status_updatedAt_idx" ON "Interview"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "InterviewTurn_interviewId_status_idx" ON "InterviewTurn"("interviewId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewTurn_interviewId_turnNumber_key" ON "InterviewTurn"("interviewId", "turnNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Evaluation_interviewTurnId_key" ON "Evaluation"("interviewTurnId");

-- CreateIndex
CREATE INDEX "Evaluation_nextAction_idx" ON "Evaluation"("nextAction");
