# InterviewMate security boundaries

Day 19 establishes the security baseline for the local MVP.

## Implemented controls

- Every REST body, query, route parameter, and multipart field is validated before use. Resume and knowledge uploads have file-count, size, MIME, extension, and content checks.
- Resume storage uses generated filenames, rejects unsafe user-directory segments, and refuses cleanup outside the configured upload root.
- Resume, job-description, candidate-answer, knowledge-gap, and knowledge-document text is treated as untrusted content. Agent prompts use explicit data blocks, Pi built-in coding tools and project context loading are disabled, and an extension blocks tools outside the per-session allowlist.
- Agent tool output is validated again with strict Zod schemas and business rules before persistence. Unknown model-generated fields are rejected.
- Pi provider requests have bounded retry and backoff settings. All Pi prompts and interview orchestration operations have a configurable hard deadline (`AGENT_OPERATION_TIMEOUT_MS`, default 90 seconds), forward aborts to `AgentSession.abort()`, and dispose sessions in `finally` blocks.
- Interview mutations are serialized per interview, use status/version checks, reject stale answers and duplicate questions, and release their lock after failure, abort, or timeout.
- API responses include no-store and browser hardening headers. Production request logs omit query strings and bodies, redact authentication headers and configured secrets, and serialize errors without causes or stack contents.
- Model credentials remain server-side. The web application contains no model-key environment variable or provider SDK integration.
- The workspace pins patched transitive versions for known high-severity
  `cross-spawn`, `minimatch`, and `effect` advisories and uses Vite 7.3.8 or
  newer. Day 20's production dependency audit reports no high or critical
  advisories; remaining findings are low/moderate.

## Deployment boundary

The current MVP identifies a candidate with `userId`; it does not yet authenticate that identity. It is suitable for local development and controlled demos, not direct public multi-user deployment. Before exposing it publicly, add authentication middleware that derives the user ID from a verified server-side session and remove client-supplied ownership IDs from API inputs.

Uploaded documents are parsed in-process. A public deployment should additionally add malware scanning and isolate document parsing in a resource-limited worker.
