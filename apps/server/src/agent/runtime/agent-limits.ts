export const DEFAULT_AGENT_OPERATION_TIMEOUT_MS = 90_000;
export const MIN_AGENT_OPERATION_TIMEOUT_MS = 1_000;
export const MAX_AGENT_OPERATION_TIMEOUT_MS = 300_000;

export function resolveAgentOperationTimeoutMs(
  value: string | number | undefined = process.env["AGENT_OPERATION_TIMEOUT_MS"],
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_AGENT_OPERATION_TIMEOUT_MS ||
    parsed > MAX_AGENT_OPERATION_TIMEOUT_MS
  ) {
    return DEFAULT_AGENT_OPERATION_TIMEOUT_MS;
  }
  return parsed;
}
