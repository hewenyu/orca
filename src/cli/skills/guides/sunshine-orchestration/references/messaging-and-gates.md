# Messaging and gates

Handle a whole `check` batch before the next `check`.

## Strict two-layer star topology

- **Layer 1 Leader -> Layer 2 Frontline Workers:** Groups (`@all`, `@idle`,
  `@codex`, `@claude`, `@antigravity`, ...) are Layer 1 Leader-only fan-out
  addresses that reach the live Layer 2 workers of your Run. `@worktree:<id>`
  also reaches the Leader coordinating in that workspace. Use groups only for
  deliberate fan-out.
- **Layer 2 Frontline Workers -> Layer 1 Leader (star-only):** Dispatched Layer
  2 workers can only send `ask`, `worker_done`, or replies back to their Layer 1
  Leader. Sending mail to sibling workers or calling `agent send` is refused,
  even after `worker_done`.
