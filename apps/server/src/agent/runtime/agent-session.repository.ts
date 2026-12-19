import type { Prisma } from "../../generated/prisma/client.js";
import type { PrismaClient } from "../../infrastructure/database/index.js";

export const AGENT_SESSION_STATUSES = ["ACTIVE", "COMPLETED", "ABORTED", "FAILED"] as const;

export type AgentSessionStatus = (typeof AGENT_SESSION_STATUSES)[number];

export interface CreateAgentSessionRecordInput {
  userId: string;
  piSessionId: string;
  metadata?: Prisma.InputJsonValue;
}
export class AgentSessionRepository {
  constructor(private readonly database: PrismaClient) {}

  create(input: CreateAgentSessionRecordInput) {
    return this.database.agentSession.create({
      data: {
        userId: input.userId,
        piSessionId: input.piSessionId,
        ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      },
    });
  }

  findByPiSessionId(piSessionId: string) {
    return this.database.agentSession.findUnique({ where: { piSessionId } });
  }

  touch(piSessionId: string, lastActiveAt = new Date()) {
    return this.database.agentSession.update({
      where: { piSessionId },
      data: { lastActiveAt },
    });
  }

  finish(
    piSessionId: string,
    status: Exclude<AgentSessionStatus, "ACTIVE">,
    endedAt = new Date(),
  ) {
    return this.database.agentSession.update({
      where: { piSessionId },
      data: { status, endedAt, lastActiveAt: endedAt },
    });
  }
}
