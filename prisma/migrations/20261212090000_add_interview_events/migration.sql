-- CreateTable
CREATE TABLE "InterviewEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "interviewId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InterviewEvent_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "InterviewEvent_interviewId_id_idx" ON "InterviewEvent"("interviewId", "id");

-- CreateIndex
CREATE INDEX "InterviewEvent_interviewId_type_idx" ON "InterviewEvent"("interviewId", "type");
