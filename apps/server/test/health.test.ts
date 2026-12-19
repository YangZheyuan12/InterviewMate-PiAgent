import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createApp } from "../src/app.js";

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /api/health", () => {
  it("returns structured service health", async () => {
    app = createApp();

    const response = await app.inject({
      method: "GET",
      url: "/api/health",
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.json()).toMatchObject({
      status: "ok",
      service: "interview-mate-server",
    });
    expect(response.json()).toEqual(
      expect.objectContaining({
        timestamp: expect.any(String),
        uptimeSeconds: expect.any(Number),
      }),
    );
  });
});
