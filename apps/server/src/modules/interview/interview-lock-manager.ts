export class InterviewLockManager {
  private readonly tails = new Map<string, Promise<void>>();

  async runExclusive<T>(interviewId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(interviewId) ?? Promise.resolve();
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.tails.set(interviewId, tail);

    await previous.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.tails.get(interviewId) === tail) {
        this.tails.delete(interviewId);
      }
    }
  }
}
