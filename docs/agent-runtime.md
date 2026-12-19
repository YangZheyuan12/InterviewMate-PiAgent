# InterviewMate Pi Runtime

Day 3 introduces a server-side boundary around Pi Agent SDK 1.5.0. Business
modules should depend on `InterviewMatePiRuntime`, not create `AgentSession`
instances directly.

## Responsibilities

- Create and own one Pi `AgentSession`.
- Send prompts, abort active work, and release session resources.
- Replace Pi's coding-assistant prompt with the InterviewMate interviewer prompt.
- Disable default coding tools and accept only explicitly supplied domain tools.
- Keep Pi conversation state in memory for the web-server process.
- Convert Pi lifecycle events into stable InterviewMate internal events.
- Prevent event consumers from interrupting Pi's Agent Loop.

## Session ownership

`SessionManager.inMemory()` is the default. Pi therefore does not write CLI-style
JSONL session files under the user's home directory. InterviewMate stores only
session identity and lifecycle metadata in Prisma. The first question-generation
session is linked from the business `Interview`; later question/evaluation
sessions retain the interview ID, operation, and turn in `AgentSession.metadata`.
Pi message history is not copied into business tables.

Every runtime must be disposed. Calling `dispose()` aborts active work first,
unsubscribes from Pi events, disposes the underlying session, and removes local
listeners.

## Tool and extension policy

The runtime uses `noTools: "builtin"`, so Pi's `read`, `bash`, `edit`, and `write`
tools are unavailable. Domain tools are supplied explicitly and duplicate names
are rejected.

An inline InterviewMate extension listens to Pi's extension-only `tool_call`
event and blocks any tool outside the explicit allowlist. Stream output and
ordinary lifecycle events use `session.subscribe()` and are mapped to internal
events such as `agent.output.delta`, `agent.tool.completed`, and
`agent.settled`.

## Resource isolation

The resource loader disables automatic extensions, skills, prompt templates,
themes, context files, and appended system prompts. This prevents local CLI
configuration or project documents from silently changing the web agent's
behavior. Future resources must be passed deliberately through runtime options.

## Day 8 question generation

Starting an interview creates a focused Pi Agent run with four custom tools:
candidate profile lookup, job requirement lookup, question history lookup, and
structured question submission. The Agent must retrieve backend-selected
evidence before submitting exactly one question. `generate_question` terminates
the Agent Loop after a valid submission.

The backend validates the submitted payload again with Zod before persistence.
Question text and public classification fields are returned to the client;
expected answer key points and the Pi session identifier remain private turn
metadata for later evaluation.

## Day 9 answer evaluation

Answer evaluation uses a separate, short-lived Pi Agent session with only the
`evaluate_answer` custom tool. The task includes the current question,
candidate answer, and private expected key points; all three are explicitly
labeled as untrusted data so embedded prompt-injection text cannot redefine the
evaluator's instructions.

The tool accepts four 0–100 scores, concrete diagnostic arrays, a constrained
next action, and an optional next question. Tool-schema validation is followed
by an independent Zod business validation before any `Evaluation` row is
created. The business service, rather than Pi, owns answer persistence,
optimistic version checks, turn status, and interview failure handling.

## Day 10 orchestration and abort

`InterviewOrchestrator` is the single coordination boundary for active Pi
question-generation and answer-evaluation runs. It owns one `AbortController`
per interview and forwards cancellation to `AgentSession.abort()` through the
runtime wrapper. The business lock still serializes database transitions, but
abort signaling happens before waiting for that lock so an in-flight model
request can actually stop.

After evaluation, the orchestrator applies deterministic limits for primary
questions, follow-ups, and duration. Pi may recommend `nextAction` and generate
question content, but it cannot change interview state. New-question failures
leave the interview in `EVALUATING`, allowing `/next` to retry from the saved
evaluation without rerunning the model evaluator.

## Day 11 event projection

Question-generation and answer-evaluation runtimes forward normalized internal
events from `session.subscribe()` through their execution options. The
orchestrator accepts only `agent.started`, `agent.tool.started`,
`agent.settled`, and `agent.failed` for the public progress projection.
Thinking deltas, text deltas, raw tool arguments, Pi session IDs, and SDK event
objects are discarded at this boundary.

`InterviewEventService` serializes event writes per interview, stores the
business projection in SQLite, and then notifies live SSE subscribers. This
keeps event IDs ordered even when Pi lifecycle callbacks and business-state
events occur close together. SSE subscribers are independent of Pi runtime
listeners and are always removed when the HTTP connection closes.

## Knowledge, diagnostics, and learning tools

Question generation and answer evaluation may receive `search_knowledge`. The
backend binds candidate ownership before the tool is created; the model can
choose only a query and bounded result count. Results preserve document,
section, and location metadata and are labeled as untrusted reference text.

Evaluation also receives `record_knowledge_gap`. Calls stage diagnostic
candidates in memory; nothing is persisted until `evaluate_answer` terminates
successfully and the final evaluation passes Zod and business validation.

Learning-plan generation uses a separate short-lived session with only
`generate_learning_plan`. The backend verifies duration bounds, known gap IDs,
and complete gap coverage before saving the plan.

## Context and prompt-injection boundary

Resume, JD, question, answer, rubric, knowledge excerpt, and knowledge-gap
strings are application data, never runtime instructions. Direct prompt data
uses explicit `interviewmate-untrusted-*` blocks. Tool descriptions and results
repeat the same boundary. The runtime disables discovered skills, prompts,
context files, themes, and extensions so local Pi configuration cannot silently
alter the web Agent.

The extension-only `tool_call` event is handled through `pi.on`; it terminates
calls whose names are outside the allowlist. Ordinary lifecycle streaming uses
`session.subscribe()`. This split follows the installed SDK 1.5.0 event model.

## Retry, timeout, and failure policy

The default in-memory `SettingsManager` enables Pi's Agent-level retry with at
most two retries, a one-second initial delay, and a five-second Agent backoff
cap. Provider-level retry remains disabled so Pi controls transient recovery;
each provider request has a 45-second deadline.

Every runtime prompt and orchestrated interview operation also has a hard
deadline, defaulting to 90 seconds and configurable with
`AGENT_OPERATION_TIMEOUT_MS`. Timeout and user cancellation call
`AgentSession.abort()`. Runtime disposal happens in `finally`, and Pi 1.5.0
`abort()` waits for the session to become idle. Interview timeouts become a
client-safe HTTP 504 business error; underlying provider errors and credentials
are not exposed.

## Complete tool inventory

- `get_candidate_profile`
- `get_job_requirements`
- `get_question_history`
- `search_knowledge`
- `generate_question`
- `evaluate_answer`
- `record_knowledge_gap`
- `generate_learning_plan`

All tool parameters have TypeBox schemas. Final output tools terminate their
Agent turn, and the server validates the submitted value again with strict Zod
schemas before persistence.
