import {
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  createAgentSession,
  getAgentDir,
  type AgentSession,
  type CreateAgentSessionOptions,
  type InlineExtension,
} from "@earendil-works/pi-coding-agent";
import { createInterviewMateExtension } from "../extensions/index.js";
import { INTERVIEWMATE_SYSTEM_PROMPT } from "../prompts/interview-system-prompt.js";
import {
  prepareInterviewTools,
  type InterviewMateTool,
} from "../tools/index.js";
import {
  mapPiEvent,
  type InterviewMateAgentEvent,
} from "./agent-events.js";
import { createWebSessionManager } from "./session-manager.js";
import { resolveAgentOperationTimeoutMs } from "./agent-limits.js";

type PiSessionSelection = Pick<
  CreateAgentSessionOptions,
  "model" | "modelRuntime" | "thinkingLevel" | "scopedModels"
>;

export interface CreateInterviewMateRuntimeOptions extends PiSessionSelection {
  cwd?: string;
  agentDir?: string;
  sessionId?: string;
  sessionManager?: SessionManager;
  settingsManager?: SettingsManager;
  systemPrompt?: string;
  tools?: readonly InterviewMateTool[];
  extensionFactories?: InlineExtension[];
  promptTimeoutMs?: number;
}

export interface PromptResult {
  sessionId: string;
  text: string | undefined;
}

export type AgentEventListener = (event: InterviewMateAgentEvent) => void;

export type PiRuntimeOperation = "create" | "prompt" | "abort" | "dispose";

export class PiRuntimeError extends Error {
  readonly operation: PiRuntimeOperation;

  constructor(operation: PiRuntimeOperation, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "PiRuntimeError";
    this.operation = operation;
  }
}

export class PiRuntimeTimeoutError extends PiRuntimeError {
  constructor(public readonly timeoutMs: number) {
    super(
      "prompt",
      `InterviewMate prompt exceeded the ${timeoutMs} ms operation limit`,
    );
    this.name = "PiRuntimeTimeoutError";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class InterviewMatePiRuntime {
  readonly sessionId: string;
  private readonly listeners = new Set<AgentEventListener>();
  private sequence = 0;
  private disposed = false;
  private abortRequested = false;

  private constructor(
    private readonly session: AgentSession,
    private readonly unsubscribeFromPi: () => void,
    private readonly promptTimeoutMs: number,
  ) {
    this.sessionId = session.sessionId;
  }

  static async create(
    options: CreateInterviewMateRuntimeOptions = {},
  ): Promise<InterviewMatePiRuntime> {
    const cwd = options.cwd ?? process.cwd();
    const tools = prepareInterviewTools(options.tools);
    const allowedToolNames = new Set(tools.map((tool) => tool.name));
    const settingsManager =
      options.settingsManager ??
      SettingsManager.inMemory({
        retry: {
          enabled: true,
          maxRetries: 2,
          baseDelayMs: 1_000,
          maxAgentDelayMs: 5_000,
          provider: {
            timeoutMs: 45_000,
            maxRetries: 0,
            maxRetryDelayMs: 5_000,
          },
        },
      });
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir: options.agentDir ?? getAgentDir(),
      settingsManager,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPromptOverride: () =>
        options.systemPrompt ?? INTERVIEWMATE_SYSTEM_PROMPT,
      appendSystemPromptOverride: () => [],
      extensionFactories: [
        {
          name: "interview-mate-guard",
          hidden: true,
          factory: createInterviewMateExtension(allowedToolNames),
        },
        ...(options.extensionFactories ?? []),
      ],
    });

    try {
      await resourceLoader.reload();
      const { session, modelFallbackMessage } = await createAgentSession({
        cwd,
        ...(options.model === undefined ? {} : { model: options.model }),
        ...(options.modelRuntime === undefined
          ? {}
          : { modelRuntime: options.modelRuntime }),
        ...(options.thinkingLevel === undefined
          ? {}
          : { thinkingLevel: options.thinkingLevel }),
        ...(options.scopedModels === undefined
          ? {}
          : { scopedModels: options.scopedModels }),
        resourceLoader,
        settingsManager,
        sessionManager:
          options.sessionManager ??
          createWebSessionManager({
            cwd,
            ...(options.sessionId === undefined
              ? {}
              : { sessionId: options.sessionId }),
          }),
        noTools: "builtin",
        customTools: tools,
      });

      if (modelFallbackMessage) {
        session.dispose();
        throw new PiRuntimeError("create", modelFallbackMessage);
      }

      let runtime: InterviewMatePiRuntime | undefined;
      const unsubscribe = session.subscribe((event) => {
        runtime?.publishPiEvent(event);
      });
      runtime = new InterviewMatePiRuntime(
        session,
        unsubscribe,
        resolveAgentOperationTimeoutMs(options.promptTimeoutMs),
      );
      return runtime;
    } catch (error: unknown) {
      if (error instanceof PiRuntimeError) {
        throw error;
      }
      throw new PiRuntimeError(
        "create",
        `Failed to create InterviewMate AgentSession: ${errorMessage(error)}`,
        error,
      );
    }
  }

  get systemPrompt(): string {
    return this.session.systemPrompt;
  }

  get activeToolNames(): readonly string[] {
    return this.session.getActiveToolNames();
  }

  get isRunning(): boolean {
    return this.session.isStreaming;
  }

  get isSessionPersistedByPi(): boolean {
    return this.session.sessionFile !== undefined;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  subscribe(listener: AgentEventListener): () => void {
    this.assertUsable("prompt");
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async prompt(text: string): Promise<PromptResult> {
    this.assertUsable("prompt");
    if (this.session.isStreaming) {
      throw new PiRuntimeError(
        "prompt",
        "The InterviewMate AgentSession is already processing a prompt",
      );
    }

    this.abortRequested = false;
    let timedOut = false;
    let timeout: NodeJS.Timeout | undefined;
    try {
      const deadline = new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          timedOut = true;
          this.abortRequested = true;
          void this.session.abort().catch(() => undefined);
          reject(new PiRuntimeTimeoutError(this.promptTimeoutMs));
        }, this.promptTimeoutMs);
        timeout.unref();
      });
      await Promise.race([this.session.prompt(text), deadline]);
      return {
        sessionId: this.sessionId,
        text: this.session.getLastAssistantText(),
      };
    } catch (error: unknown) {
      if (timedOut || error instanceof PiRuntimeTimeoutError) {
        const timeoutError =
          error instanceof PiRuntimeTimeoutError
            ? error
            : new PiRuntimeTimeoutError(this.promptTimeoutMs);
        this.publishFailure("prompt", timeoutError.message);
        throw timeoutError;
      }
      const message = errorMessage(error);
      if (!this.abortRequested) {
        this.publishFailure("prompt", message);
      }
      throw new PiRuntimeError(
        "prompt",
        `InterviewMate prompt failed: ${message}`,
        error,
      );
    } finally {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      this.abortRequested = false;
    }
  }

  async abort(): Promise<void> {
    this.assertUsable("abort");
    this.abortRequested = true;
    try {
      await this.session.abort();
    } catch (error: unknown) {
      const message = errorMessage(error);
      this.publishFailure("abort", message);
      throw new PiRuntimeError(
        "abort",
        `Failed to abort InterviewMate AgentSession: ${message}`,
        error,
      );
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }

    try {
      if (this.session.isStreaming) {
        this.abortRequested = true;
        await this.session.abort();
      }
    } catch (error: unknown) {
      const message = errorMessage(error);
      this.publishFailure("dispose", message);
      throw new PiRuntimeError(
        "dispose",
        `Failed to dispose InterviewMate AgentSession: ${message}`,
        error,
      );
    } finally {
      this.unsubscribeFromPi();
      this.session.dispose();
      this.listeners.clear();
      this.disposed = true;
      this.abortRequested = false;
    }
  }

  private assertUsable(operation: PiRuntimeOperation): void {
    if (this.disposed) {
      throw new PiRuntimeError(
        operation,
        "The InterviewMate AgentSession has already been disposed",
      );
    }
  }

  private nextEventContext(): {
    id: string;
    sessionId: string;
    occurredAt: string;
  } {
    this.sequence += 1;
    return {
      id: `${this.sessionId}:${this.sequence}`,
      sessionId: this.sessionId,
      occurredAt: new Date().toISOString(),
    };
  }

  private publishPiEvent(
    event: Parameters<typeof mapPiEvent>[0],
  ): void {
    const context = this.nextEventContext();
    const mapped = mapPiEvent(event, context);
    if (mapped) {
      this.publish(mapped);
      return;
    }
    this.sequence -= 1;
  }

  private publishFailure(
    operation: PiRuntimeOperation,
    message: string,
  ): void {
    this.publish({
      ...this.nextEventContext(),
      type: "agent.failed",
      operation,
      message,
    });
  }

  private publish(event: InterviewMateAgentEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Event consumers must not interrupt Pi's Agent Loop.
      }
    }
  }
}
