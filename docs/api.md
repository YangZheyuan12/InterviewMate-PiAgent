# InterviewMate API

The development base URL is `http://127.0.0.1:3000`. JSON request bodies,
query strings, route parameters, and multipart fields are validated with Zod
before reaching business services. Unless noted otherwise, successful responses
are JSON.

`GET /api/health` returns service status, timestamp, and process uptime without
requiring a candidate.

Errors use a stable envelope:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Request data is invalid",
    "issues": []
  }
}
```

`issues` is present only for request-validation errors. Agent and internal
errors never expose provider responses, API keys, private rubrics, stack traces,
or Pi event structures.

## Day 5 profile ingestion

The Day 5 endpoints require an existing `User`. Live document analysis uses the
Pi Agent Runtime and its configured model credentials. Tests replace only the
analyzer boundary with deterministic data; PDF parsing, validation, file
storage, Zod validation, and Prisma writes remain real.

### Upload a resume

`POST /api/profile/resume`

Content type: `multipart/form-data`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `userId` | text | yes | Existing InterviewMate user ID |
| `title` | text | no | Defaults to the original filename |
| `file` | PDF | yes | One `application/pdf` file, maximum 5 MiB and 50 pages |

Only PDFs with extractable text are supported in Day 5. OCR for scanned
resumes is intentionally deferred.

```bash
curl -X POST http://127.0.0.1:3000/api/profile/resume \
  -F "userId=USER_ID" \
  -F "title=Backend Resume" \
  -F "file=@resume.pdf;type=application/pdf"
```

Successful responses contain resume metadata, page and character counts, and
the validated analysis. Raw resume text and the internal storage path are not
returned.

The analysis contains:

- `technicalStack`
- `projects`, including technologies, highlights, and deep-dive points
- `technicalClaims`, each with source evidence
- `potentialDeepDivePoints`

### Create a target job

`POST /api/jobs`

```json
{
  "userId": "USER_ID",
  "title": "Backend Intern",
  "company": "Example Company",
  "direction": "BACKEND_INTERN",
  "description": "Build Node.js services and design reliable APIs."
}
```

`direction` must be one of `FRONTEND_INTERN`, `BACKEND_INTERN`, or
`AI_AGENT_INTERN`.

The validated analysis contains responsibilities, required and optional
skills, preferred skills, and likely interview focus areas.

### Validation and failure behavior

Documents are labeled as untrusted content in the Pi analysis prompt. Text
inside a resume or JD cannot redefine InterviewMate's system instructions.
The Pi Agent must submit its result through the matching structured-output
tool. InterviewMate then applies the Zod business schema before any database
write.

Common error codes:

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | Fields failed request validation |
| 404 | `USER_NOT_FOUND` | The user does not exist |
| 413 | `UPLOAD_TOO_LARGE` | PDF exceeds the upload limit |
| 415 | `UNSUPPORTED_FILE` | Upload is not declared as a PDF |
| 422 | `INVALID_PDF` | File signature is not a PDF |
| 422 | `PDF_TEXT_NOT_FOUND` | PDF has no extractable text |
| 502 | `ANALYSIS_FAILED` | Pi model execution failed or did not call the output tool |
| 502 | `INVALID_ANALYSIS_OUTPUT` | Model output failed the Zod schema |

## Day 6 candidate profile

### Initialize a candidate

`POST /api/profile/users`

```json
{
  "email": "candidate@example.com",
  "displayName": "Candidate"
}
```

The operation is idempotent by email and returns the existing user when one is
already present. This endpoint exists to make the Day 6 development workflow
usable; it is not an authentication or authorization mechanism.

### Get the candidate profile

`GET /api/profile?userId=USER_ID&resumeId=RESUME_ID&jobId=JOB_ID`

`resumeId` and `jobId` are optional. When omitted, the newest source owned by
the user is selected. A caller cannot select another user's resume or job.

The response contains:

- selected resume and job metadata;
- target job direction;
- projects, technical claims, deep-dive points, requirements, and focus areas;
- `claimedSkills`, `verifiedSkills`, `weakSkills`, and `unverifiedSkills`.

Profile generation synchronizes evidence into `CandidateSkill`. Resume evidence
creates `CLAIMED` skills, while job-only requirements create `UNVERIFIED`
skills. Existing `VERIFIED` and `WEAK` states are never downgraded by document
analysis because interview evidence is authoritative.

### Reanalyze profile sources

`POST /api/profile/analyze`

```json
{
  "userId": "USER_ID",
  "resumeId": "RESUME_ID",
  "jobId": "JOB_ID"
}
```

At least one source ID is required. InterviewMate submits saved source text to
the Pi analysis tools again, validates every result, updates the selected
sources, synchronizes skills, and returns the refreshed profile. Invalid model
output does not replace the previous structured analysis.

## Day 7 interview lifecycle

### Create an interview

`POST /api/interviews`

```json
{
  "userId": "USER_ID",
  "resumeId": "RESUME_ID",
  "jobId": "JOB_ID",
  "title": "Backend practice",
  "direction": "BACKEND_INTERN",
  "mode": "COMPREHENSIVE",
  "config": {
    "maxQuestions": 10,
    "maxFollowUpsPerQuestion": 2,
    "durationMinutes": 45,
    "knowledgeAreas": ["Node.js", "Databases"]
  }
}
```

`resumeId`, `jobId`, `title`, and `config` are optional. A selected resume or
job must belong to the candidate, and the interview direction must match the
selected job. When source IDs are omitted, creation fixes the newest available
resume and newest job matching the requested direction onto the interview, so
later uploads cannot silently change its context. New interviews begin in
`PENDING`.

### Start, cancel, and query

- `POST /api/interviews/:id/start` with `{ "userId": "USER_ID" }`
- `POST /api/interviews/:id/abort` with `{ "userId": "USER_ID" }`
- `GET /api/interviews/:id?userId=USER_ID`
- `GET /api/interviews?userId=USER_ID&limit=10`

Starting validates and builds the Interview Context, moves `PENDING` to
`RUNNING`, asks Pi Agent to generate the first question, saves turn 1, and then
moves the interview to `WAITING_ANSWER`. If Pi fails to submit a valid question,
the interview moves to `FAILED` and the API returns HTTP 502. Aborting moves any
non-terminal state to `CANCELLED`. Terminal interviews cannot be restarted or
cancelled. The query response includes ordered turns and their optional
evaluations, but excludes private question-generation metadata such as expected
answer key points.

All mutations for one interview are serialized in the server process and also
use a version-checked database update. Conflicting or illegal transitions
return HTTP 409 instead of overwriting newer state.

Day 8 implements first-question delivery, Day 9 adds answer submission and
evaluation, and Day 10 consumes the validated evaluation through adaptive
backend orchestration.

### Day 8 question-generation tools

The first-question AgentSession has only these tools:

- `get_candidate_profile`
- `get_job_requirements`
- `get_question_history`
- `generate_question`

The final tool validates the question, topic, type, difficulty, evidence, and
private expected key points. Resume, job, project, and skill strings remain
untrusted data and cannot replace the question-generation system prompt.

## Day 9 answer evaluation

### Submit an answer

`POST /api/interviews/:id/answer`

```json
{
  "userId": "USER_ID",
  "turnNumber": 1,
  "answer": "The event loop processes callbacks by phase and drains microtasks between callback work."
}
```

The interview must be in `WAITING_ANSWER`, `turnNumber` must match the current
turn, and that turn must be `ASKED`. The explicit turn number prevents a
retried request from being applied to a newly generated follow-up.
The server saves the answer, moves the interview to `EVALUATING`, and runs a
focused Pi Agent session with only the `evaluate_answer` tool. A successful
response marks the turn `EVALUATED` and attaches a structured evaluation.
Day 10 orchestration then creates a follow-up, generates the next primary
question, or completes the interview.

Each evaluation includes 0–100 scores for `correctness`, `completeness`,
`depth`, and `expression`, together with `missingPoints`, `misconceptions`,
`expressionIssues`, `nextAction`, and an optional `nextQuestion`. `nextAction`
is one of `deepen`, `clarify`, `advance`, or `finish`.

The backend applies Zod and business-rule validation after the tool call. In
particular, `deepen` and `clarify` require a next question; `advance` and
`finish` require correctness and completeness of at least 60; and `finish`
requires an average score of at least 75. The private expected key points and
Pi evaluation session ID are never returned by the interview API.

An invalid or stale repeat submission returns HTTP 409. If Pi cannot submit a valid
evaluation, the already-received answer remains stored for diagnosis, the
interview moves to `FAILED`, and the API returns HTTP 502 with
`ANSWER_EVALUATION_FAILED`.

## Day 10 adaptive orchestration

After a successful evaluation, the backend—not the model—interprets
`nextAction`:

- `deepen` and `clarify` create an adaptive `FOLLOW_UP` turn while the
  configured per-topic follow-up budget remains;
- `advance` generates a new evidence-driven primary question through the Day 8
  Pi question tools;
- `finish` completes the interview;
- exhausting `maxQuestions` or `durationMinutes` also completes the interview;
- exhausting `maxFollowUpsPerQuestion` changes to a new primary topic, or
  completes when the primary-question budget is also exhausted.

The question-history tool receives all assessed questions and knowledge areas,
so a new primary-question Agent run can avoid repetition. Follow-up metadata
records its parent turn and depth privately; it is not exposed to the client.

### Retry orchestration

`POST /api/interviews/:id/next`

```json
{ "userId": "USER_ID" }
```

Answer submission normally advances automatically. If generation of the next
primary question fails, the validated answer and evaluation remain stored and
the interview remains `EVALUATING`. After the model or credential issue is
fixed, `/next` retries only orchestration—it does not reevaluate or duplicate
the answer. A recoverable generation failure returns HTTP 502 with
`NEXT_QUESTION_GENERATION_FAILED`.

### Abort behavior

`POST /api/interviews/:id/abort` first sends an abort signal to any active Pi
Agent run, then obtains the per-interview lock and moves the business interview
to `CANCELLED`. This allows a long-running question-generation or evaluation
request to be interrupted without permitting concurrent database writes.

## Day 11 SSE business events

`GET /api/interviews/:id/events?userId=USER_ID`

The endpoint returns `text/event-stream`. Each message has a numeric SQLite
event ID, a business event name, and a JSON body:

```text
id: 42
event: question.generated
data: {"id":42,"interviewId":"...","type":"question.generated","payload":{"turnNumber":2,"question":"..."},"occurredAt":"..."}
```

Persisted event types are:

- `interview.started`
- `question.generated`
- `answer.received`
- `evaluation.completed`
- `followup.generated`
- `interview.completed`
- `interview.failed`
- `interview.cancelled`
- `agent.progress`

`agent.progress` is an InterviewMate business projection of selected Pi
`session.subscribe()` events. It exposes only an operation, safe phase, and
human-readable label. Pi session IDs, raw event structures, tool arguments,
model output deltas, and thinking content are never sent to the browser.

On reconnect, browsers send `Last-Event-ID` automatically. The server replays
only events with a greater ID before continuing live delivery. A
`lastEventId` query parameter is also accepted for diagnostics. The stream
deduplicates events that arrive while history is being loaded, emits a
15-second heartbeat, and closes after completed, failed, or cancelled events.
Clients should still deduplicate by event ID because network reconnects can
repeat already received bytes.

The Day 11 Interview Room opens this stream after interview creation, displays
the current question and four scores, submits answers with the current
`turnNumber`, and closes its `EventSource` when the interview reaches a terminal
state.

## Day 12 knowledge base

### Import a document

`POST /api/knowledge`

Content type: `multipart/form-data`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `userId` | text | yes | Existing InterviewMate user ID |
| `name` | text | no | Display name; defaults to the filename without extension |
| `file` | PDF or Markdown | yes | One file, maximum 10 MiB; PDFs are limited to 100 pages |

PDF files must contain selectable text. Markdown files must be UTF-8 and use a
`.md` or `.markdown` extension. Markdown is chunked by heading and paragraph;
PDF chunks retain page and paragraph positions. The response contains document
metadata plus indexed character and chunk counts. Reimporting identical bytes
for the same user returns `DOCUMENT_ALREADY_IMPORTED` with HTTP 409.

### Search imported knowledge

`GET /api/knowledge?userId=USER_ID&query=event%20loop&limit=5`

Search uses the SQLite FTS5 index and never returns another user's chunks.
Each result contains `documentName`, `sectionTitle`, `sourceLocation`, a marked
source `excerpt`, and a relevance `score`. `limit` defaults to 8 and is bounded
from 1 to 20.

### List documents

`GET /api/knowledge/documents?userId=USER_ID`

The response lists source metadata and `chunkCount`; raw document text is not
returned.

### Pi Agent tool

The live question-generation and answer-evaluation sessions receive
`search_knowledge`. Its schema exposes only `query` and an optional `limit`;
the owning `userId` is bound by the backend and cannot be selected by the
model. Tool output marks excerpts as untrusted document content and includes
the document, section, and location required for attribution.

## Day 13 knowledge gaps and interview report

### Gap recording

The answer-evaluation Agent receives `record_knowledge_gap` alongside
`evaluate_answer`. A call contains:

- `type`: `MISCONCEPTION`, `MISSING_KNOWLEDGE`, `INSUFFICIENT_DEPTH`, or
  `EXPRESSION`;
- a title, summary, evidence, and proposed severity;
- one to five related knowledge-node names.

Tool calls only stage candidate records. The backend waits for the terminating
`evaluate_answer` call, validates the complete evaluation, discards staged gap
types that are inconsistent with it, recalculates severity from the final
scores, and then saves the evaluation, gaps, node links, and skill evidence in
one transaction. Model parameters never contain `userId`, `interviewId`, or
`interviewTurnId`; those ownership fields are bound by the backend.

Evaluations also produce deterministic fallback gaps from missing points,
misconceptions, depth below 60, and expression issues. This ensures diagnostics
are not lost if the model omits an optional staging tool call.

### Get an interview report

`GET /api/interviews/:id/report?userId=USER_ID`

Reports are available only when the interview is `COMPLETED`; otherwise the API
returns HTTP 409 with `INTERVIEW_REPORT_NOT_READY`. Cross-user requests return
404.

The response contains:

- overall and four-dimension average scores;
- each evaluated turn with its question, answer, scores, and evidence;
- topic outcomes classified as `VERIFIED`, `WEAK`, or `UNVERIFIED`;
- structured knowledge gaps with linked and adjacent knowledge nodes;
- strengths, weaknesses, and deterministic improvement recommendations.

After every validated evaluation, the assessed topic updates
`CandidateSkill`. Technical gaps produce `WEAK`; sufficiently strong evidence
without misconceptions produces `VERIFIED`; inconclusive evidence preserves an
existing status. A later strong interview can therefore verify a previously
weak skill.

## Day 14 learning plans

### Create a plan

`POST /api/study-plans`

```json
{
  "userId": "USER_ID",
  "interviewId": "COMPLETED_INTERVIEW_ID",
  "durationDays": 7
}
```

The source interview must belong to the candidate, be completed, have at least
one open knowledge gap, and not already own a plan. Pi submits the plan through
`generate_learning_plan`. The backend rejects unknown gap IDs, days beyond the
requested duration, incomplete gap coverage, and invalid task/resource fields.

### List and get plans

- `GET /api/study-plans?userId=USER_ID`
- `GET /api/study-plans/:id?userId=USER_ID`

Responses include the source interview, ordered daily tasks, primary knowledge
nodes, linked gaps, resources, retest questions, status, and optional retest
scores. Cross-user requests return 404.

### Update a task

`PATCH /api/study-plans/:planId/tasks/:taskId`

```json
{
  "userId": "USER_ID",
  "status": "COMPLETED",
  "retestScore": 85
}
```

Task status is `TODO`, `IN_PROGRESS`, or `COMPLETED`. A retest score from 0 to
100 is accepted only when completing a task. Completed tasks cannot be reopened
and a recorded retest cannot be overwritten. When all tasks complete, the plan
completes. A score of at least 80 verifies the related candidate skill and can
resolve linked gaps after every task for that gap passes; a score below 60 marks
the skill weak.

## Security and operational responses

All `/api` JSON responses use `Cache-Control: private, no-store` and browser
hardening headers. SSE uses `no-cache, no-transform` because it is a live stream.

Common operational errors include:

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | Zod validation failed |
| 404 | `*_NOT_FOUND` | Resource is absent or not owned by the candidate |
| 409 | `INTERVIEW_CONFLICT` | Version/state changed during the request |
| 409 | `STALE_INTERVIEW_TURN` | Answer targets an older turn |
| 409 | `AGENT_RUN_IN_PROGRESS` | Another Agent operation owns the interview |
| 413 | `UPLOAD_TOO_LARGE` | Multipart file exceeds its endpoint limit |
| 502 | `*_GENERATION_FAILED` | Agent/model failed or submitted invalid output |
| 504 | `AGENT_OPERATION_TIMEOUT` | Agent exceeded the configured hard deadline |

The current MVP uses a client-supplied development `userId`; this is ownership
scoping, not authentication. Public deployment must derive user identity from a
verified server-side session.
