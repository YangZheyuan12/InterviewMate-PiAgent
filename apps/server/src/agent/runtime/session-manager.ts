import { SessionManager } from "@earendil-works/pi-coding-agent";

export interface CreateWebSessionOptions {
  cwd: string;
  sessionId?: string;
}
export function createWebSessionManager(
  options: CreateWebSessionOptions,
): SessionManager {
  return SessionManager.inMemory(
    options.cwd,
    options.sessionId === undefined ? undefined : { id: options.sessionId },
  );
}
