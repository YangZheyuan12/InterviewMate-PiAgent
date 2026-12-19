import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

export function createInterviewMateExtension(
  allowedToolNames: ReadonlySet<string>,
): ExtensionFactory {
  return (pi) => {
    pi.on("tool_call", (event) => {
      if (allowedToolNames.has(event.toolName)) {
        return undefined;
      }

      return {
        block: true,
        terminate: true,
        reason: `Tool is not available to the InterviewMate agent: ${event.toolName}`,
      };
    });
  };
}
