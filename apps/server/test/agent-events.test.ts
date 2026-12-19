import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { mapPiEvent } from "../src/agent/runtime/index.js";

const context = {
  id: "session-18:7",
  sessionId: "session-18",
  occurredAt: "2026-12-19T08:00:00.000Z",
};

function event(value: unknown): AgentSessionEvent {
  return value as AgentSessionEvent;
}

describe("Day 18 Pi event normalization", () => {
  it("maps lifecycle and text-delta events without exposing Pi payloads", () => {
    expect(mapPiEvent(event({ type: "agent_start" }), context)).toEqual({
      ...context,
      type: "agent.started",
    });
    expect(
      mapPiEvent(
        event({
          type: "message_update",
          assistantMessageEvent: { type: "text_delta", delta: "partial" },
        }),
        context,
      ),
    ).toEqual({ ...context, type: "agent.output.delta", delta: "partial" });
    expect(
      mapPiEvent(event({ type: "agent_settled", aborted: true }), context),
    ).toEqual({ ...context, type: "agent.settled", aborted: true });
  });

  it("keeps tool-call correlation IDs across start and completion", () => {
    expect(
      mapPiEvent(
        event({
          type: "tool_execution_start",
          toolCallId: "tool-call-18",
          toolName: "search_knowledge",
          args: { query: "event loop" },
        }),
        context,
      ),
    ).toEqual({
      ...context,
      type: "agent.tool.started",
      toolCallId: "tool-call-18",
      toolName: "search_knowledge",
    });
    expect(
      mapPiEvent(
        event({
          type: "tool_execution_end",
          toolCallId: "tool-call-18",
          toolName: "search_knowledge",
          result: {},
          isError: false,
          durationMs: 24,
        }),
        context,
      ),
    ).toEqual({
      ...context,
      type: "agent.tool.completed",
      toolCallId: "tool-call-18",
      toolName: "search_knowledge",
      isError: false,
      durationMs: 24,
    });
  });

  it("maps retry and compaction progress into stable business events", () => {
    expect(
      mapPiEvent(
        event({
          type: "auto_retry_start",
          attempt: 2,
          maxAttempts: 4,
          delayMs: 500,
        }),
        context,
      ),
    ).toEqual({
      ...context,
      type: "agent.retry.scheduled",
      attempt: 2,
      maxAttempts: 4,
      delayMs: 500,
    });
    expect(
      mapPiEvent(
        event({ type: "compaction_start", reason: "threshold" }),
        context,
      ),
    ).toEqual({
      ...context,
      type: "agent.compaction.started",
      reason: "threshold",
    });
    expect(
      mapPiEvent(
        event({
          type: "compaction_end",
          reason: "overflow",
          aborted: false,
        }),
        context,
      ),
    ).toEqual({
      ...context,
      type: "agent.compaction.completed",
      reason: "overflow",
      aborted: false,
    });
  });

  it("does not forward thinking tokens or unrelated session internals", () => {
    expect(
      mapPiEvent(
        event({
          type: "message_update",
          assistantMessageEvent: {
            type: "thinking_delta",
            delta: "private reasoning",
          },
        }),
        context,
      ),
    ).toBeUndefined();
    expect(
      mapPiEvent(
        event({ type: "queue_update", steering: [], followUp: [] }),
        context,
      ),
    ).toBeUndefined();
  });
});
