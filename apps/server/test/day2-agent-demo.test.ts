import { describe, expect, it } from "vitest";
import { runDay2AbortDemo, runDay2AgentDemo } from "../src/agent/day2-demo.js";

describe("Pi Agent Day 2 demo", () => {
  it("runs the real AgentSession loop with an offline faux provider", async () => {
    const result = await runDay2AgentDemo("开始面试准备检查。");

    expect(result.responseText).toBe(
      "InterviewMate AgentSession 已准备好进行技术面试。",
    );
    expect(result.lastAssistantText).toBe(result.responseText);
    expect(result.model.provider).toMatch(/^interview-mate-faux-/);
    expect(result.model.id).toBe("faux-1");
    expect(result.providerCallCount).toBe(1);
    expect(result.pendingResponseCount).toBe(0);
    expect(result.eventTypes).toContain("agent_start");
    expect(result.eventTypes).toContain("message_update");
    expect(result.eventTypes).toContain("agent_settled");
    expect(result.disposed).toBe(true);
  });

  it("aborts an active AgentSession and waits until it is idle", async () => {
    const result = await runDay2AbortDemo();

    expect(result.providerCallCount).toBe(1);
    expect(result.isStreamingAfterAbort).toBe(false);
    expect(result.disposed).toBe(true);
  });
});
