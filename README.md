# InterviewMate

AI-powered Technical Interview Training Agent for computer-science students and technical job seekers.

InterviewMate combines a candidate's resume evidence, target job description, imported technical knowledge, and prior interview performance to run adaptive text interviews, diagnose knowledge gaps, produce reports, and generate retest-driven learning plans.

Pi Agent SDK 1.5.0 is the core Agent Runtime. The server embeds Pi through `createAgentSession()` and uses Pi's native Agent Loop, custom tools, session lifecycle, events, retries, and cancellation. It does not embed the Pi CLI in the browser and does not reimplement the Agent Loop.

## Product loop

```text
Resume + JD + knowledge sources
        -> candidate profile
        -> evidence-driven interview
        -> structured evaluation and adaptive follow-up
        -> knowledge-gap report
        -> personalized study plan and retest
        -> updated cross-interview skill profile
```

Supported directions are Frontend Intern, Backend Intern, and AI Agent Intern. Interview modes are comprehensive, fundamentals, and project deep-dive.

## Implemented features

- Text-based adaptive interviews with backend-controlled state and limits.
- Resume PDF parsing and structured resume/JD analysis.
- Separate claimed, verified, weak, and unverified skill states.
- Pi-native domain tools for candidate context, retrieval, questions, evaluation, gaps, and learning plans.
- Four evaluation dimensions: correctness, completeness, depth, and expression.
- Candidate-scoped PDF/Markdown knowledge base with SQLite FTS5 and source locations.
- Persisted, resumable SSE business events with `Last-Event-ID` replay.
- Interview reports, linked knowledge gaps, adjacent knowledge nodes, and skill outcomes.
- Daily learning tasks, retest scores, gap resolution, and cross-interview ability tracking.
- Strict model-output validation, prompt-injection boundaries, timeouts, aborts, retries, and per-interview concurrency control.

## Technology

- Web: React 19, TypeScript, Vite, Tailwind CSS, shadcn-style components, Zustand, React Router.
- Server: Node.js, Fastify 5, Zod, TypeBox, Pi Agent SDK 1.5.0.
- Data: SQLite, Prisma 7, SQLite FTS5.
- Tests: Vitest, Fastify injection tests, real migrations, Pi Faux Provider.

## Requirements

- Node.js 22.19 or newer.
- pnpm 10 or newer. The repository lockfile was generated with pnpm 11.25.0.
- A Pi-supported model credential for live resume analysis and interviews. Automated tests do not require a key.

Confirm the local environment:

```bash
node --version
pnpm --version
git --version
```

## First-time setup

From the repository root:

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm db:generate
pnpm db:migrate
```

On macOS/Linux, replace the copy command with `cp .env.example .env`.

The default SQLite database is `prisma/dev.db`. Uploaded resumes are written below `data/uploads/resumes`; both paths are ignored by Git.
The migration command creates the SQLite directory and file on a fresh checkout before applying all migrations.

### Pi authentication

InterviewMate uses the Pi credentials and model configuration available to the server process. Either run Pi and use `/login`, or set a supported provider key before starting the server, for example:

```powershell
$env:ANTHROPIC_API_KEY = "..."
# or
$env:OPENAI_API_KEY = "..."
```

Never place provider keys in `apps/web`, a `VITE_*` variable, source control, or browser storage. Interactive Pi credentials are stored in Pi's private agent directory; `auth.json` must not be committed.

If several models are configured, use Pi's normal model configuration to choose the default. InterviewMate deliberately uses the installed SDK/runtime configuration rather than hard-coding a provider.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `file:../../prisma/dev.db` | Prisma SQLite URL, resolved from `apps/server` |
| `RESUME_UPLOAD_DIR` | `../../data/uploads/resumes` | Server-side resume storage root |
| `AGENT_OPERATION_TIMEOUT_MS` | `90000` | Hard Agent operation deadline; valid range 1000-300000 ms |
| `LOG_LEVEL` | `info` | Fastify/Pino log level |
| `HOST` | `127.0.0.1` | Fastify listen address |
| `PORT` | `3000` | Fastify listen port |

Provider-specific key variables such as `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, or `GEMINI_API_KEY` are read by Pi, not by the web app.

## Development

Start both applications in one terminal:

```bash
pnpm dev
```

Or start them separately:

```bash
pnpm dev:server
pnpm dev:web
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to Fastify at `http://127.0.0.1:3000`. The health endpoint is `GET /api/health`.

Candidate initialization in the UI is a development workflow, not login. Use the same browser profile to retain the selected development candidate ID.

## Demo

The complete manual walkthrough is in `demo/README.md`. It includes:

- a text-based PDF resume at `output/pdf/interviewmate-demo-resume.pdf`;
- a Backend Intern JD in `demo/job-backend-intern.json`;
- an importable Markdown knowledge source in `demo/backend-interview-notes.md`.

The flow covers candidate initialization, resume/JD analysis, knowledge import, live interview and SSE progress, report generation, learning-plan creation, and retest-based skill updates.

## Database commands

```bash
pnpm db:generate
pnpm db:migrate
pnpm --filter @interview-mate/server prisma:studio
```

For a deployed database, use:

```bash
pnpm --filter @interview-mate/server prisma:migrate:deploy
```

## Verification

```bash
pnpm verify
```

This runs TypeScript checks, 74 deterministic server tests, and production builds. Tests create isolated temporary SQLite databases, apply the real migrations, and use Pi's local Faux Provider without a network model call.

Individual commands are also available:

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Production build

```bash
pnpm build
pnpm --filter @interview-mate/server start
```

The server build starts on port 3000. The Vite output is written to `apps/web/dist`; serve it with a static host or reverse proxy and forward `/api` to Fastify. The current server does not serve the web build itself.

## Architecture and documentation

- `docs/architecture.md` - system boundaries, state machine, context and event paths.
- `docs/agent-runtime.md` - Pi integration, sessions, tools, extensions, retries and aborts.
- `docs/database.md` - entities, ownership, indexes, FTS5 and migrations.
- `docs/api.md` - REST and SSE contracts.
- `docs/security.md` - implemented controls and deployment limitations.
- `docs/testing.md` - deterministic test layers and commands.
- `docs/DEVELOPMENT_PLAN.md` - original 20-day implementation plan.

## Current limitations

- Text interviews only; voice interfaces are reserved but not implemented.
- Text-based PDFs only; scanned documents need OCR before upload.
- SQLite FTS5 retrieval only; embeddings/vector search are a future extension.
- No production authentication. The API currently accepts a development `userId`; add verified server-side identity middleware before public multi-user deployment.
- No malware scanner or isolated document worker in the local MVP.

## Project status

The 20-day MVP scope is complete. Day 20 acceptance passed from a clean directory using the frozen lockfile: database migrations, 74 tests, type checking, production builds, and the compiled server health check all succeeded.
