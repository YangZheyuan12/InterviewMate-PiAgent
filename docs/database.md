# InterviewMate Database

Day 4 uses Prisma ORM 7.10.1 with a local SQLite database. The Prisma schema and
migrations live in the repository-level `prisma/` directory. The generated
client is written under the server source tree and is regenerated before build,
typecheck, and test commands.

## Core models

- `User` owns all candidate data.
- `Resume` stores file metadata and reserves fields for extracted text and
  validated structured analysis.
- `Job` stores the target role and raw job description, with a field reserved
  for validated structured analysis.
- `CandidateSkill` tracks claimed, verified, weak, and unverified skills. The
  `(userId, normalizedName)` unique constraint prevents duplicate skills that
  differ only in case or surrounding whitespace.
- `AgentSession` maps an InterviewMate user to a unique Pi `sessionId`. It stores
  lifecycle metadata only; Pi conversation messages remain owned by Pi's
  `SessionManager`.
- `Interview` stores the business interview lifecycle, selected profile
  sources, configuration, current state, and an optimistic-concurrency version.
- `InterviewTurn` stores one ordered question and answer within an interview.
  `(interviewId, turnNumber)` is unique.
- `Evaluation` stores one structured four-dimension assessment per turn. The
  one-to-one constraint prevents duplicate evaluations for the same answer.
- `InterviewEvent` stores ordered, client-safe business events for SSE replay.
  Its auto-incrementing integer key is used as the SSE event ID, and
  `(interviewId, id)` supports efficient `Last-Event-ID` history queries.
- `Document` stores candidate-owned PDF or Markdown source metadata and
  extracted text. `DocumentChunk` stores ordered, source-attributed sections
  used by retrieval.
- `KnowledgeNode` and `KnowledgeRelation` establish the relational knowledge
  graph foundation for diagnostics. Relations cannot point from a node
  to itself and are unique by source, target, and relation type.
- `KnowledgeGap` records a validated misconception, missing point, lack of
  depth, or expression issue against a specific interview turn. It retains the
  evidence, severity, lifecycle status, and candidate ownership.
- `KnowledgeGapNode` is the many-to-many bridge between gaps and knowledge
  nodes, allowing one issue to affect several related concepts without a graph
  database.
- `StudyPlan` belongs to one candidate and one completed source interview. It
  stores the validated Agent plan, duration, lifecycle status, and generating
  Pi session identifier.
- `StudyTask` stores ordered daily work, a primary knowledge node, resources,
  a retest question, status, and optional retest score. `StudyTaskGap` links a
  task to every gap it addresses.
- `DocumentChunkFts` is an SQLite FTS5 virtual table rather than a Prisma model.
  Insert, update, delete, and document-rename triggers keep it synchronized
  with `DocumentChunk` while preserving the owning user ID for scoped search.

Candidate-owned records use foreign keys with cascade deletion, including an
interview's event history, knowledge documents, chunks, nodes, relations, and
diagnostic gaps. Optional
resume, job, and AgentSession links on an interview use `SET NULL`, so deleting
a source does not destroy interview history. Frequently queried user, status,
direction, turn-number, and creation-time columns have indexes.

The first successful question-generation `AgentSession` is linked directly to
its `Interview`. Additional question-generation and answer-evaluation sessions
are candidate-owned `AgentSession` rows whose metadata contains the interview
and operation/turn identity. Only lifecycle metadata is stored; raw Pi messages
remain owned by Pi's `SessionManager`.

## Commands

Run these from the repository root:

```bash
pnpm --filter @interview-mate/server prisma:generate
pnpm --filter @interview-mate/server prisma:migrate:dev --name change_name
pnpm --filter @interview-mate/server prisma:migrate:deploy
pnpm --filter @interview-mate/server prisma:studio
```

The development database defaults to `prisma/dev.db`. Set `DATABASE_URL` to a
different `file:` URL when an isolated database is required.

The migration scripts create the configured SQLite directory and empty file
when needed before invoking Prisma. This makes first-time `pnpm db:migrate`
reliable on Windows; non-`file:` datasource URLs are left untouched.
