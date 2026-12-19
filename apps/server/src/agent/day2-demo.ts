import {
  ModelRuntime,
  SessionManager,
  SettingsManager,
  createAgentSession,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import {
  InMemoryCredentialStore,
  fauxAssistantMessage,
  fauxProvider,
  type FauxProviderHandle,
} from "@earendil-works/pi-ai";

const DEFAULT_PROMPT = "用一句话说明你已经准备好进行技术面试。";
const DEFAULT_RESPONSE = "InterviewMate AgentSession 已准备好进行技术面试。";

export interface Day2DemoResult {
  prompt: string;
  responseText: string;
  lastAssistantText: string | undefined;
  sessionId: string;
  model: {
    provider: string;
    id: string;
  };
  eventTypes: string[];
  providerCallCount: number;
  pendingResponseCount: number;
  disposed: boolean;
}

export interface Day2AbortResult {
  sessionId: string;
  providerCallCount: number;
  isStreamingAfterAbort: boolean;
  promptError: string | undefined;
  disposed: boolean;
}

interface DemoSession {
  session: AgentSession;
  faux: FauxProviderHandle;
}

async function waitForProviderCall(
  faux: FauxProviderHandle,
  timeoutMs = 2_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (faux.state.callCount === 0) {
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for the Faux Provider call to start");
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function createFauxSession(options: {
  response: string;
  tokensPerSecond?: number;
}): Promise<DemoSession> {
  const faux = fauxProvider({
    provider: `interview-mate-faux-${crypto.randomUUID()}`,
    ...(options.tokensPerSecond === undefined
      ? {}
      : { tokensPerSecond: options.tokensPerSecond }),
  });
  faux.setResponses([fauxAssistantMessage(options.response)]);

  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);

  const { session, modelFallbackMessage } = await createAgentSession({
    cwd: process.cwd(),
    model: faux.getModel(),
    modelRuntime,
    sessionManager: SessionManager.inMemory(process.cwd()),
    settingsManager: SettingsManager.inMemory(),
    noTools: "all",
  });

  if (modelFallbackMessage) {
    session.dispose();
    throw new Error(`Pi model fallback: ${modelFallbackMessage}`);
  }

  return { session, faux };
}

export async function runDay2AgentDemo(
  prompt = DEFAULT_PROMPT,
): Promise<Day2DemoResult> {
  const { session, faux } = await createFauxSession({ response: DEFAULT_RESPONSE });
  const eventTypes: string[] = [];
  let responseText = "";
  const result: Day2DemoResult = {
    prompt,
    responseText,
    lastAssistantText: undefined,
    sessionId: session.sessionId,
    model: {
      provider: faux.getModel().provider,
      id: faux.getModel().id,
    },
    eventTypes,
    providerCallCount: 0,
    pendingResponseCount: 0,
    disposed: false,
  };

  const unsubscribe = session.subscribe((event) => {
    eventTypes.push(event.type);
    if (
      event.type === "message_update" &&
      event.assistantMessageEvent.type === "text_delta"
    ) {
      responseText += event.assistantMessageEvent.delta;
    }
  });

  try {
    await session.prompt(prompt);
    result.responseText = responseText;
    result.lastAssistantText = session.getLastAssistantText();
    result.providerCallCount = faux.state.callCount;
    result.pendingResponseCount = faux.getPendingResponseCount();
  } finally {
    unsubscribe();
    session.dispose();
    result.disposed = true;
  }

  return result;
}

export async function runDay2AbortDemo(): Promise<Day2AbortResult> {
  const { session, faux } = await createFauxSession({
    response: "这是一条故意放慢的模拟回复，用于验证 AgentSession.abort 可以中止正在执行的模型流。".repeat(
      20,
    ),
    tokensPerSecond: 20,
  });
  let resolveAgentStarted: (() => void) | undefined;
  const agentStarted = new Promise<void>((resolve) => {
    resolveAgentStarted = resolve;
  });
  const result: Day2AbortResult = {
    sessionId: session.sessionId,
    providerCallCount: 0,
    isStreamingAfterAbort: true,
    promptError: undefined,
    disposed: false,
  };

  const unsubscribe = session.subscribe((event) => {
    if (event.type === "agent_start") {
      resolveAgentStarted?.();
    }
  });

  try {
    const promptPromise = session.prompt("请生成一段较长的回答。");
    await agentStarted;
    await waitForProviderCall(faux);
    await session.abort();

    try {
      await promptPromise;
    } catch (error: unknown) {
      result.promptError = error instanceof Error ? error.message : String(error);
    }

    result.providerCallCount = faux.state.callCount;
    result.isStreamingAfterAbort = session.isStreaming;
  } finally {
    unsubscribe();
    session.dispose();
    result.disposed = true;
  }

  return result;
}
