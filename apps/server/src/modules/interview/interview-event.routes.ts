import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import { InterviewDomainError } from "./interview.errors.js";
import {
  InterviewEventService,
  isTerminalInterviewEvent,
  type InterviewBusinessEvent,
} from "./interview-events.js";
import {
  InterviewEventQuerySchema,
  InterviewIdParamsSchema,
} from "./interview.schemas.js";
import { safeErrorForLog } from "../../utils/safe-error-log.js";

function sendRouteError(error: unknown, reply: FastifyReply) {
  if (error instanceof InterviewDomainError) {
    return reply.code(error.statusCode).send({
      error: { code: error.code, message: error.message },
    });
  }
  if (error instanceof ZodError) {
    return reply.code(400).send({
      error: {
        code: "INVALID_REQUEST",
        message: "Request data is invalid",
        issues: error.issues,
      },
    });
  }
  reply.log.error(
    { error: safeErrorForLog(error) },
    "Interview event stream failed",
  );
  return reply.code(500).send({
    error: { code: "INTERNAL_ERROR", message: "Interview event stream failed" },
  });
}

function parseLastEventId(
  header: string | string[] | undefined,
  queryValue: number | undefined,
): number {
  const value = Array.isArray(header) ? header[0] : header;
  if (value === undefined || value.trim() === "") {
    return queryValue ?? 0;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new InterviewDomainError(
      "INVALID_LAST_EVENT_ID",
      "Last-Event-ID must be a non-negative integer",
      400,
    );
  }
  return parsed;
}

export function registerInterviewEventRoutes(
  app: FastifyInstance,
  events: InterviewEventService,
): void {
  app.get("/api/interviews/:id/events", async (request, reply) => {
    let unsubscribe = (): void => undefined;
    try {
      const { id } = InterviewIdParamsSchema.parse(request.params);
      const query = InterviewEventQuerySchema.parse(request.query);
      const afterId = parseLastEventId(
        request.headers["last-event-id"],
        query.lastEventId,
      );
      const pending: InterviewBusinessEvent[] = [];
      let replaying = true;
      let liveSend: ((event: InterviewBusinessEvent) => void) | undefined;
      unsubscribe = events.subscribe(id, (event) => {
        if (replaying) {
          pending.push(event);
        } else {
          liveSend?.(event);
        }
      });
      let disconnectedDuringReplay = false;
      const handleEarlyClose = (): void => {
        disconnectedDuringReplay = true;
        unsubscribe();
      };
      request.raw.once("close", handleEarlyClose);

      let history: InterviewBusinessEvent[];
      try {
        history = await events.listAfter(query.userId, id, afterId);
      } catch (error: unknown) {
        unsubscribe();
        throw error;
      }

      if (disconnectedDuringReplay) {
        reply.hijack();
        return;
      }

      reply.hijack();
      reply.raw.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      reply.raw.write("retry: 3000\n\n");

      let closed = false;
      let lastSentId = afterId;
      let heartbeat: NodeJS.Timeout | undefined;
      const close = (): void => {
        if (closed) {
          return;
        }
        closed = true;
        unsubscribe();
        if (heartbeat !== undefined) {
          clearInterval(heartbeat);
        }
        if (!reply.raw.writableEnded) {
          reply.raw.end();
        }
      };
      const send = (event: InterviewBusinessEvent): void => {
        if (closed || event.id <= lastSentId) {
          return;
        }
        lastSentId = event.id;
        reply.raw.write(
          `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
        );
        if (isTerminalInterviewEvent(event.type)) {
          close();
        }
      };

      liveSend = send;
      for (const event of history) {
        send(event);
      }
      replaying = false;
      for (const event of pending.sort((left, right) => left.id - right.id)) {
        send(event);
      }

      if (!closed) {
        heartbeat = setInterval(() => {
          if (!closed) {
            reply.raw.write(": keep-alive\n\n");
          }
        }, 15_000);
        heartbeat.unref();
        request.raw.removeListener("close", handleEarlyClose);
        request.raw.once("close", close);
        reply.raw.once("error", close);
      }
    } catch (error: unknown) {
      unsubscribe();
      if (!reply.sent) {
        return sendRouteError(error, reply);
      }
    }
  });
}
