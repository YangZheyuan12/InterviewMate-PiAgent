# InterviewMate architecture

InterviewMate is a pnpm monorepo and modular monolith. The React client, Fastify API, business modules, Pi Agent Runtime, and SQLite persistence are separate code boundaries but deploy as one web application and one server process.

## System view

```mermaid
flowchart LR
  Browser[React web app] -->|REST| API[Fastify API]
  Browser <-->|SSE business events| API
  API --> Profile[Profile module]
  API --> Interview[Interview service and state machine]
  API --> Knowledge[Knowledge and FTS5 module]
  API --> Learning[Learning-plan module]
  Profile --> Runtime[InterviewMate Pi Runtime]
  Interview --> Runtime
  Learning --> Runtime
  Runtime -->|AgentSession and Agent Loop| Model[Configured model provider]
  Runtime -->|allowlisted custom tools| Tools[Interview domain tools]
  Tools --> Profile
  Tools --> Knowledge
  Profile --> DB[(SQLite / Prisma)]
  Interview --> DB
  Knowledge --> DB
  Learning --> DB
```

Pi is an in-process reasoning runtime, not a CLI subprocess and not a thin chat-completions wrapper. `createAgentSession()` owns the Agent Loop, tool-result feedback, provider retries, cancellation, and lifecycle events.

## Repository boundaries

```text
apps/web       React, routing, Zustand state, REST clients, SSE client
apps/server    Fastify composition root, business modules, Pi integration
packages/shared  Transport types shared by browser and server
prisma         SQLite schema and ordered migrations
docs           Architecture, API, database, runtime, security, testing
demo           Demo JD, knowledge document, and walkthrough
output/pdf     Text-based demo resume accepted by the upload API
```

The server modules are organized around profile ingestion, interviews, knowledge diagnostics, and learning. Repositories own Prisma queries; services own business rules; the `agent/` tree owns SDK-specific code. Business services do not call provider APIs directly.

## Three session concepts

- `Interview` is the complete business interview, including state, selected resume/JD, limits, turns, gaps, and report.
- `InterviewTurn` is one question/answer pair and its optional `Evaluation`.
- Pi `AgentSession` is a short-lived reasoning/tool execution context for one question-generation, answer-evaluation, document-analysis, or learning-plan operation.

The first successful question-generation session is linked from `Interview.agentSessionId`. Every successful interview question/evaluation session also gets an `AgentSession` business record containing its Pi session ID and interview operation metadata. Raw Pi message history is not duplicated in Prisma; Pi's `SessionManager` remains authoritative for Pi conversation state.

## Interview control flow

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> RUNNING: start
  RUNNING --> WAITING_ANSWER: question saved
  WAITING_ANSWER --> EVALUATING: answer saved
  EVALUATING --> FOLLOW_UP: clarification/depth needed
  FOLLOW_UP --> WAITING_ANSWER: follow-up saved
  EVALUATING --> WAITING_ANSWER: next primary question saved
  EVALUATING --> COMPLETED: limits or finish rule
  PENDING --> CANCELLED: abort
  RUNNING --> CANCELLED: abort
  WAITING_ANSWER --> CANCELLED: abort
  EVALUATING --> CANCELLED: abort
  FOLLOW_UP --> CANCELLED: abort
  RUNNING --> FAILED: unrecoverable generation failure
  EVALUATING --> FAILED: unrecoverable evaluation failure
```

The backend owns every transition. Pi returns structured question/evaluation candidates and a recommended next action, but it cannot directly update interview state. A per-interview lock serializes in-process mutations, and version-checked updates prevent stale database writes.

## Agent and tool boundaries

The runtime replaces Pi's coding-assistant prompt, disables built-in coding tools, prevents automatic project/skill/context discovery, uses in-memory Pi sessions, and installs an extension that blocks tools outside the current allowlist.

Implemented tools are:

- `get_candidate_profile`
- `get_job_requirements`
- `get_question_history`
- `search_knowledge`
- `generate_question`
- `evaluate_answer`
- `record_knowledge_gap`
- `generate_learning_plan`

Tool parameters use TypeBox schemas. Returned model data is validated again with strict Zod schemas and deterministic business rules before a transaction writes it.

## Context management

Interview Context is rebuilt from business data for each Agent operation. It includes the selected candidate profile, resume evidence, target job, interview configuration, bounded question history, and relevant retrieved knowledge. It does not append an unlimited browser transcript.

Resume, JD, answer, knowledge-document, and diagnostic strings are explicitly labeled as untrusted data. Knowledge retrieval is scoped to the backend-bound user ID. Tool output never lets the model choose ownership identifiers.

## Event path

Pi session events are normalized to internal Agent events. Only safe lifecycle progress is projected into persisted InterviewMate business events. Raw SDK structures, thinking, tool arguments, private rubrics, and Pi session IDs never cross the SSE boundary.

SQLite gives each business event an ordered numeric ID. SSE reconnect uses `Last-Event-ID`, replays missed rows, deduplicates live events received during replay, sends heartbeats, and closes on terminal interview events.

## Persistence and retrieval

Prisma manages relational business data in SQLite. FTS5 is maintained by migration-created triggers over `DocumentChunk`, preserving source location and candidate ownership. Knowledge-node relations use ordinary relational tables rather than a graph database.

## Runtime and deployment

Development runs Vite on port 5173 and Fastify on port 3000; Vite proxies `/api`. Production builds the web and server independently. The MVP currently has no authentication layer and accepts a development `userId`, so public deployment requires verified server-side identity middleware. See `security.md` for the remaining deployment boundaries.
