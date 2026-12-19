# Automated testing

InterviewMate uses Vitest for deterministic unit and API integration tests.
The suite runs without a model API key and never makes a real LLM request.
The Day 20 baseline is 19 test files and 74 tests.

## Commands

```bash
pnpm typecheck
pnpm test
pnpm build
# or all three in order
pnpm verify
```

Run one server test file while developing:

```bash
pnpm --filter @interview-mate/server test -- interview-api.test.ts
```

## Test layers

- Pure domain tests cover the interview state machine, Zod request schemas,
  structured Agent output rules, and abort-signal forwarding.
- Pi integration tests use the SDK's local Faux Provider. They exercise the
  real AgentSession loop, custom tools, tool-result feedback, cancellation,
  and normalized lifecycle events without network access.
- API integration tests create an isolated temporary SQLite database, apply
  the real migrations, and call Fastify through `app.inject()`.
- Persistence tests verify candidate ownership, interview concurrency,
  duplicate submission handling, knowledge isolation, report generation,
  Pi session association, learning task transitions, and skill-profile updates.
- SSE tests verify ordered history replay, header and query cursor recovery,
  terminal events, invalid cursor handling, and cross-user isolation.

## Pi event assertions

Tests treat Pi SDK events as an internal protocol:

- tool start and completion are correlated by `toolCallId`;
- `agent_settled` represents the end of one Agent operation;
- private `thinking_delta` content is not projected to InterviewMate events;
- event-listener failures cannot interrupt the Agent Loop;
- timeout or client cancellation is forwarded through `AbortSignal`.

Security tests cover strict unknown-field rejection, prompt-data delimiter
escaping, credential redaction, bounded Agent deadlines, API hardening headers,
and resume-storage path containment.

No test should depend on an API key, a network model, execution timing from a
real provider, or Pi's default coding tools.

Day 20 also validates a separate clean copy with
`pnpm install --frozen-lockfile`, all database migrations, `pnpm verify`, and
an HTTP request to the compiled server's `/api/health` endpoint.
