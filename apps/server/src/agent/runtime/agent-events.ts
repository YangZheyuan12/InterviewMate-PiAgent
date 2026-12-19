import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";

interface RuntimeEventBase {
  id: string;
  sessionId: string;
  occurredAt: string;
}
export type InterviewMateAgentEvent =
  | (RuntimeEventBase & { type: "agent.started" })
  | (RuntimeEventBase & { type: "agent.turn.started" })
  | (RuntimeEventBase & { type: "agent.turn.completed" })
  | (RuntimeEventBase & { type: "agent.output.delta"; delta: string })
  | (RuntimeEventBase & {
      type: "agent.tool.started";
      toolCallId: string;
      toolName: string;
    })
  | (RuntimeEventBase & {
      type: "agent.tool.completed";
      toolCallId: string;
      toolName: string;
      isError: boolean;
      durationMs?: number;
    })
  | (RuntimeEventBase & {
      type: "agent.retry.scheduled";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
    })
  | (RuntimeEventBase & {
      type: "agent.compaction.started";
      reason: "manual" | "threshold" | "overflow";
    })
  | (RuntimeEventBase & {
      type: "agent.compaction.completed";
      reason: "manual" | "threshold" | "overflow";
      aborted: boolean;
    })
  | (RuntimeEventBase & { type: "agent.settled"; aborted: boolean })
  | (RuntimeEventBase & {
      type: "agent.failed";
      operation: "create" | "prompt" | "abort" | "dispose";
      message: string;
    });

export interface AgentEventContext {
  id: string;
  sessionId: string;
  occurredAt: string;
}

export function mapPiEvent(
  event: AgentSessionEvent,
  context: AgentEventContext,
): InterviewMateAgentEvent | undefined {
  switch (event.type) {
    case "agent_start":
      return { ...context, type: "agent.started" };
    case "turn_start":
      return { ...context, type: "agent.turn.started" };
    case "turn_end":
      return { ...context, type: "agent.turn.completed" };
    case "message_update":
      if (event.assistantMessageEvent.type === "text_delta") {
        return {
          ...context,
          type: "agent.output.delta",
          delta: event.assistantMessageEvent.delta,
        };
      }
      return undefined;
    case "tool_execution_start":
      return {
        ...context,
        type: "agent.tool.started",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
      };
    case "tool_execution_end":
      return {
        ...context,
        type: "agent.tool.completed",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        isError: event.isError,
        ...(event.durationMs === undefined
          ? {}
          : { durationMs: event.durationMs }),
      };
    case "auto_retry_start":
      return {
        ...context,
        type: "agent.retry.scheduled",
        attempt: event.attempt,
        maxAttempts: event.maxAttempts,
        delayMs: event.delayMs,
      };
    case "compaction_start":
      return {
        ...context,
        type: "agent.compaction.started",
        reason: event.reason,
      };
    case "compaction_end":
      return {
        ...context,
        type: "agent.compaction.completed",
        reason: event.reason,
        aborted: event.aborted,
      };
    case "agent_settled":
      return { ...context, type: "agent.settled", aborted: event.aborted };
    default:
      return undefined;
  }
}
