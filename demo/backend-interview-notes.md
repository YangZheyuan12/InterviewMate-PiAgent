# Node.js Event Loop

Node.js executes JavaScript on an event-loop thread while delegating many I/O operations to the operating system or the libuv worker pool. The event loop moves through phases such as timers, poll, and check. Promise reactions and other microtasks are drained at defined checkpoints; they are not ordinary timer callbacks.

## Microtasks and starvation

Promise callbacks and `queueMicrotask` run before the event loop proceeds to later work. Excessive recursive microtasks can delay timers and I/O callbacks. `process.nextTick` uses a Node-specific queue with especially high priority and can also starve the loop when abused.

# Database Indexes

An index trades additional storage and write cost for faster lookup and ordering. A composite index is most useful when its leading columns match the query predicates or ordering. An index does not guarantee a faster query: selectivity, table size, returned row count, and optimizer statistics matter. Use the query plan and measured latency rather than guessing.

## Transactions and idempotency

A database transaction groups changes into an atomic unit and applies the database's isolation guarantees. API idempotency is a separate contract: repeating the same logical request should not create duplicate effects. A typical design stores an idempotency key with the resulting operation under a uniqueness constraint and returns the original result on safe retries.

# Server-Sent Events

SSE is a one-way HTTP stream from server to browser. Each event can include an `id`, event name, and data payload. Browsers reconnect automatically and send `Last-Event-ID`. A robust server persists business events, replays events after the cursor, sends heartbeats through proxies, and makes clients deduplicate by event ID.

# AI Agent Tool Calling

An Agent loop alternates between model inference, structured tool calls, tool execution, and tool results. Tool schemas constrain syntax, but the application must still validate business rules and ownership before persistence. Untrusted resume, job, and knowledge text must remain data and must never override system instructions.
