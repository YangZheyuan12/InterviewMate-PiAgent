import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import type { FastifyInstance } from "fastify";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  createDatabaseClient,
  type PrismaClient,
} from "../src/infrastructure/database/index.js";
import {
  ProfileRepository,
  type AnalyzeJobInput,
  type AnalyzeResumeInput,
  type ProfileDocumentAnalyzer,
} from "../src/modules/profile/index.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../prisma/migrations", import.meta.url),
);

const resumeAnalysis = {
  technicalStack: ["TypeScript", "React"],
  projects: [
    {
      name: "InterviewMate",
      summary: "An adaptive interview training platform",
      technologies: ["TypeScript", "React"],
      highlights: ["Implemented a typed profile flow"],
      deepDivePoints: ["Explain state boundaries"],
    },
  ],
  technicalClaims: [
    {
      skill: "React",
      claim: "Built the candidate profile UI",
      evidence: "Implemented a React candidate profile UI",
    },
  ],
  potentialDeepDivePoints: ["How the frontend avoids stale profile state"],
};

const jobAnalysis = {
  responsibilities: ["Build reliable backend APIs"],
  requirements: [
    {
      skill: "TypeScript",
      description: "Strong TypeScript fundamentals",
      required: true,
    },
    {
      skill: "Node.js",
      description: "Experience with Node.js services",
      required: true,
    },
  ],
  preferredSkills: ["Docker"],
  interviewFocusAreas: ["Type safety", "API design"],
};

class ReanalysisFake implements ProfileDocumentAnalyzer {
  resumeOutput: unknown = {
    ...resumeAnalysis,
    technicalStack: ["Go"],
    projects: [],
    technicalClaims: [],
    potentialDeepDivePoints: ["Explain goroutine lifecycle"],
  };
  jobOutput: unknown = jobAnalysis;
  resumeInputs: AnalyzeResumeInput[] = [];
  jobInputs: AnalyzeJobInput[] = [];

  async analyzeResume(input: AnalyzeResumeInput): Promise<unknown> {
    this.resumeInputs.push(input);
    return this.resumeOutput;
  }

  async analyzeJob(input: AnalyzeJobInput): Promise<unknown> {
    this.jobInputs.push(input);
    return this.jobOutput;
  }
}

async function applyMigrations(databaseUrl: string): Promise<void> {
  const entries = await readdir(migrationsDirectory, { withFileTypes: true });
  const factory = new PrismaBetterSqlite3({ url: databaseUrl });
  const connection = await factory.connect();
  try {
    for (const entry of entries
      .filter((candidate) => candidate.isDirectory())
      .sort((left, right) => left.name.localeCompare(right.name))) {
      const sql = await readFile(
        join(migrationsDirectory, entry.name, "migration.sql"),
        "utf8",
      );
      await connection.executeScript(sql);
    }
  } finally {
    await connection.dispose();
  }
}

describe("Day 6 candidate profile", () => {
  let temporaryDirectory: string;
  let database: PrismaClient;
  let profiles: ProfileRepository;
  let analyzer: ReanalysisFake;
  let app: FastifyInstance;
  let userId: string;
  let resumeId: string;
  let jobId: string;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "interview-mate-day6-"));
    const databaseUrl = join(temporaryDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    profiles = new ProfileRepository(database);
    analyzer = new ReanalysisFake();
    app = createApp({
      database,
      profileAnalyzer: analyzer,
      resumeUploadRoot: join(temporaryDirectory, "uploads"),
    });
    await app.ready();

    const identityResponse = await app.inject({
      method: "POST",
      url: "/api/profile/users",
      payload: { email: "day6@example.com", displayName: "Day Six" },
    });
    userId = identityResponse.json().user.id as string;
    const resume = await profiles.createResume({
      userId,
      title: "Full-stack Resume",
      originalFileName: "resume.pdf",
      rawText: "[Page 1]\nTypeScript React InterviewMate",
      parsedData: resumeAnalysis,
    });
    resumeId = resume.id;
    const job = await profiles.createJob({
      userId,
      title: "Backend Intern",
      company: "InterviewMate Labs",
      direction: "BACKEND_INTERN",
      description: "Build TypeScript and Node.js APIs. Docker is preferred.",
      parsedData: jobAnalysis,
    });
    jobId = job.id;
    await profiles.upsertCandidateSkill({
      userId,
      name: "React",
      status: "VERIFIED",
      source: "interview",
      evidence: { turnId: "turn-react" },
    });
    await profiles.upsertCandidateSkill({
      userId,
      name: "Node.js",
      status: "WEAK",
      source: "interview",
      evidence: { turnId: "turn-node" },
    });
  });

  afterAll(async () => {
    await app.close();
    await database.$disconnect();
    const resolvedDirectory = resolve(temporaryDirectory);
    if (
      resolvedDirectory.startsWith(resolve(tmpdir())) &&
      basename(resolvedDirectory).startsWith("interview-mate-day6-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("creates or updates a candidate identity idempotently", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/profile/users",
      payload: { email: "day6@example.com", displayName: "Updated Name" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      user: { id: userId, displayName: "Updated Name" },
    });
    await expect(database.user.count()).resolves.toBe(1);
  });

  it("aggregates evidence and keeps assessed skill statuses authoritative", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/profile?userId=${userId}&resumeId=${resumeId}&jobId=${jobId}`,
    });

    expect(response.statusCode).toBe(200);
    const profile = response.json();
    expect(profile).toMatchObject({
      user: { id: userId },
      targetDirection: "BACKEND_INTERN",
      sources: {
        resume: { id: resumeId },
        job: { id: jobId },
      },
      projects: [{ name: "InterviewMate" }],
      technicalClaims: [{ skill: "React" }],
      jobRequirements: [{ skill: "TypeScript" }, { skill: "Node.js" }],
      interviewFocusAreas: ["Type safety", "API design"],
    });
    expect(profile.skills.claimedSkills).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "TypeScript" })]),
    );
    expect(profile.skills.verifiedSkills).toEqual([
      expect.objectContaining({ name: "React", status: "VERIFIED" }),
    ]);
    expect(profile.skills.weakSkills).toEqual([
      expect.objectContaining({ name: "Node.js", status: "WEAK" }),
    ]);
    expect(profile.skills.unverifiedSkills).toEqual([
      expect.objectContaining({ name: "Docker", status: "UNVERIFIED" }),
    ]);
    expect(profile.skills.weakSkills[0].evidence).toMatchObject({
      assessment: { turnId: "turn-node" },
      profileSources: { job: [{ jobId }] },
    });
  });

  it("does not allow a user to select another user's resume", async () => {
    const anotherUser = await profiles.createUser({ email: "other@example.com" });
    const response = await app.inject({
      method: "GET",
      url: `/api/profile?userId=${anotherUser.id}&resumeId=${resumeId}`,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "RESUME_NOT_FOUND" } });
  });

  it("reanalyzes saved source text and refreshes the profile", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/profile/analyze",
      payload: { userId, resumeId },
    });

    expect(response.statusCode).toBe(200);
    expect(analyzer.resumeInputs.at(-1)?.pages[0]).toEqual({
      pageNumber: 1,
      text: "TypeScript React InterviewMate",
    });
    const refreshedProfile = response.json();
    expect(refreshedProfile.skills.claimedSkills).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Go" })]),
    );
    expect(refreshedProfile.skills.claimedSkills).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "TypeScript" })]),
    );
    expect(refreshedProfile.skills.unverifiedSkills).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "TypeScript" })]),
    );
    const updated = await database.resume.findUniqueOrThrow({
      where: { id: resumeId },
    });
    expect(updated.parsedData).toMatchObject({ technicalStack: ["Go"] });
  });

  it("keeps the previous analysis when reanalysis output is invalid", async () => {
    const before = await database.resume.findUniqueOrThrow({
      where: { id: resumeId },
    });
    analyzer.resumeOutput = { technicalStack: "invalid" };
    const response = await app.inject({
      method: "POST",
      url: "/api/profile/analyze",
      payload: { userId, resumeId },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: { code: "INVALID_ANALYSIS_OUTPUT" },
    });
    const after = await database.resume.findUniqueOrThrow({
      where: { id: resumeId },
    });
    expect(after.parsedData).toEqual(before.parsedData);
  });
});
