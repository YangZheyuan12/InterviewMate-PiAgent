import { readFile, readdir, rm, mkdtemp } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentSessionRepository } from "../src/agent/runtime/index.js";
import {
  createDatabaseClient,
  type PrismaClient,
} from "../src/infrastructure/database/index.js";
import { ProfileRepository } from "../src/modules/profile/index.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../prisma/migrations", import.meta.url),
);

async function applyMigrations(databaseUrl: string): Promise<void> {
  const migrationEntries = await readdir(migrationsDirectory, {
    withFileTypes: true,
  });
  const factory = new PrismaBetterSqlite3({ url: databaseUrl });
  const connection = await factory.connect();

  try {
    for (const entry of migrationEntries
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

describe("Day 4 database layer", () => {
  let databaseDirectory: string;
  let database: PrismaClient;
  let profiles: ProfileRepository;
  let sessions: AgentSessionRepository;

  beforeAll(async () => {
    databaseDirectory = await mkdtemp(
      join(tmpdir(), "interview-mate-day4-"),
    );
    const databaseUrl = join(databaseDirectory, "test.db");
    await applyMigrations(databaseUrl);
    database = createDatabaseClient({ url: databaseUrl });
    profiles = new ProfileRepository(database);
    sessions = new AgentSessionRepository(database);
  });

  afterAll(async () => {
    await database.$disconnect();
    const resolvedDirectory = resolve(databaseDirectory);
    const resolvedTemp = resolve(tmpdir());
    if (
      resolvedDirectory.startsWith(resolvedTemp) &&
      basename(resolvedDirectory).startsWith("interview-mate-day4-")
    ) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });

  it("persists a complete candidate profile and updates normalized skills", async () => {
    const user = await profiles.createUser({
      email: "candidate@example.com",
      displayName: "Candidate",
    });
    await profiles.createResume({
      userId: user.id,
      title: "Backend Resume",
      originalFileName: "resume.pdf",
      contentHash: "sha256:test",
    });
    await profiles.createJob({
      userId: user.id,
      title: "Backend Intern",
      company: "InterviewMate Labs",
      direction: "BACKEND_INTERN",
      description: "Node.js, databases, and API design",
    });
    const firstSkill = await profiles.upsertCandidateSkill({
      userId: user.id,
      name: "TypeScript",
      status: "CLAIMED",
      source: "resume",
    });
    const updatedSkill = await profiles.upsertCandidateSkill({
      userId: user.id,
      name: " typescript ",
      status: "VERIFIED",
      confidence: 0.85,
      evidence: { source: "interview", turnId: "turn-1" },
    });

    expect(updatedSkill.id).toBe(firstSkill.id);
    expect(updatedSkill.status).toBe("VERIFIED");

    const profile = await profiles.getCandidateProfile(user.id);
    expect(profile).toMatchObject({
      id: user.id,
      email: "candidate@example.com",
      resumes: [{ originalFileName: "resume.pdf" }],
      jobs: [{ direction: "BACKEND_INTERN" }],
      skills: [{ name: "typescript", status: "VERIFIED" }],
    });

    const renamed = await profiles.updateUser(user.id, {
      displayName: "Updated Candidate",
    });
    expect(renamed.displayName).toBe("Updated Candidate");
  });

  it("maps a unique Pi session and deletes owned records with the user", async () => {
    const user = await profiles.createUser({ email: "session@example.com" });
    const record = await sessions.create({
      userId: user.id,
      piSessionId: "pi-session-day4",
      metadata: { runtime: "pi-agent", version: "1.5.0" },
    });

    expect(record.status).toBe("ACTIVE");
    const finishedAt = new Date("2026-12-07T00:00:00.000Z");
    const completed = await sessions.finish(
      record.piSessionId,
      "COMPLETED",
      finishedAt,
    );
    expect(completed).toMatchObject({
      status: "COMPLETED",
      endedAt: finishedAt,
      lastActiveAt: finishedAt,
    });

    await expect(
      sessions.create({
        userId: user.id,
        piSessionId: "pi-session-day4",
      }),
    ).rejects.toThrow();

    await profiles.deleteUser(user.id);
    await expect(sessions.findByPiSessionId(record.piSessionId)).resolves.toBeNull();
  });
});
