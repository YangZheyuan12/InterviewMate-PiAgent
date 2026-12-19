import type { InterviewMateAgentEvent } from "../../agent/runtime/index.js";

export interface InterviewAgentExecutionOptions {
  signal?: AbortSignal;
  onAgentEvent?: (event: InterviewMateAgentEvent) => void;
}

export function forwardAbortSignal(
  signal: AbortSignal | undefined,
  abort: () => Promise<void>,
): () => void {
  if (signal === undefined) {
    return () => undefined;
  }

  const forward = (): void => {
    void abort().catch(() => undefined);
  };
  if (signal.aborted) {
    forward();
  } else {
    signal.addEventListener("abort", forward, { once: true });
  }
  return () => signal.removeEventListener("abort", forward);
}
