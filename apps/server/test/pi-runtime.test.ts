import { afterEach, describe, expect, it } from "vitest";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  InMemoryCredentialStore,
  fauxAssistantMessage,
  fauxProvider,
} from "@earendil-works/pi-ai";
import {
  InterviewMatePiRuntime,
  PiRuntimeError,
  type InterviewMateAgentEvent,
} from "../src/agent/runtime/index.js";

const runtimes: InterviewMatePiRuntime[] = [];

async function createTestRuntime(response: string) {
  const faux = fauxProvider({
    provider: `interview-mate-runtime-test-${crypto.randomUUID()}`,
  });
  faux.setResponses([fauxAssistantMessage(response)]);

  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);

  const runtime = await InterviewMatePiRuntime.create({
    cwd: process.cwd(),
    model: faux.getModel(),
    modelRuntime,
  });
  runtimes.push(runtime);
  return { runtime, faux };
}

afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()));
});

describe("InterviewMatePiRuntime", () => {
  it("uses the interview prompt, no coding tools, and an in-memory session", async () => {
    const { runtime } = await createTestRuntime("已准备好。");

    expect(runtime.systemPrompt).toContain("You are InterviewMate");
    expect(runtime.systemPrompt).not.toContain("expert coding assistant");
    expect(runtime.activeToolNames).toEqual([]);
    expect(runtime.sessionId).toBeTruthy();
    expect(runtime.isSessionPersistedByPi).toBe(false);
  });

  it("runs Pi's agent loop and emits normalized InterviewMate events", async () => {
    const { runtime, faux } = await createTestRuntime(
      "InterviewMate 已准备好开始技术面试。",
    );
    const events: InterviewMateAgentEvent[] = [];
    const unsubscribe = runtime.subscribe((event) => events.push(event));

    const result = await runtime.prompt("请确认面试运行时已经就绪。");
    unsubscribe();

    expect(result.text).toBe("InterviewMate 已准备好开始技术面试。");
    expect(faux.state.callCount).toBe(1);
    expect(events.some((event) => event.type === "agent.started")).toBe(true);
    expect(
      events.some((event) => event.type === "agent.output.delta"),
    ).toBe(true);
    expect(events.at(-1)).toMatchObject({
      type: "agent.settled",
      aborted: false,
    });
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    expect(events.every((event) => event.sessionId === runtime.sessionId)).toBe(
      true,
    );
  });

  it("isolates a failing event consumer from Pi's Agent Loop", async () => {
    const { runtime } = await createTestRuntime("Agent loop still completed.");
    const unsubscribe = runtime.subscribe(() => {
      throw new Error("Synthetic SSE consumer failure");
    });

    await expect(runtime.prompt("continue despite listener failure")).resolves.toMatchObject({
      text: "Agent loop still completed.",
    });
    unsubscribe();
  });

  it("disposes idempotently and rejects later prompts", async () => {
    const { runtime } = await createTestRuntime("不会被使用");

    await runtime.dispose();
    await runtime.dispose();

    expect(runtime.isDisposed).toBe(true);
    await expect(runtime.prompt("不能再执行")).rejects.toBeInstanceOf(
      PiRuntimeError,
    );
  });
});
