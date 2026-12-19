import { createApp } from "./app.js";
import { safeErrorForLog } from "./utils/safe-error-log.js";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const app = createApp({
  logger: {
    level: process.env["LOG_LEVEL"] ?? "info",
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.headers.x-api-key",
        "res.headers.set-cookie",
      ],
      censor: "[REDACTED]",
    },
    serializers: {
      req(request) {
        return {
          id: request.id,
          method: request.method,
          path: request.url?.split("?", 1)[0],
        };
      },
      res(response) {
        return { statusCode: response.statusCode };
      },
      err(error) {
        const safe = safeErrorForLog(error);
        return {
          type: safe.name,
          message: safe.message,
          stack: "[REDACTED]",
          ...(safe.code === undefined ? {} : { code: safe.code }),
        };
      },
    },
  },
});

try {
  await app.listen({ host, port });
} catch (error) {
  app.log.error({ error: safeErrorForLog(error) }, "Server startup failed");
  process.exit(1);
}

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "Shutting down server");
  await app.close();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
