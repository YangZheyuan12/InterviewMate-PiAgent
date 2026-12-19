import { describe, expect, it, vi } from "vitest";
import { forwardAbortSignal } from "../src/modules/interview/agent-execution.js";

describe("Day 18 Agent execution cancellation", () => {
  it("forwards a signal that was already aborted", async () => {
    const controller = new AbortController();
    controller.abort("request cancelled");
    const abort = vi.fn(async () => undefined);

    const cleanup = forwardAbortSignal(controller.signal, abort);
    await vi.waitFor(() => expect(abort).toHaveBeenCalledTimes(1));
    cleanup();
  });

  it("turns a deadline into one Agent abort request", async () => {
    const abort = vi.fn(async () => undefined);
    const cleanup = forwardAbortSignal(AbortSignal.timeout(10), abort);

    await vi.waitFor(() => expect(abort).toHaveBeenCalledTimes(1));
    cleanup();
  });

  it("removes the abort listener after an operation settles", async () => {
    const controller = new AbortController();
    const abort = vi.fn(async () => undefined);
    const cleanup = forwardAbortSignal(controller.signal, abort);

    cleanup();
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(abort).not.toHaveBeenCalled();
  });
});
