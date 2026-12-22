# Messaging and gates

Handle a whole `check` batch before the next `check`.

## Strict two-layer star topology

- **Layer 1 Dictator -> Layer 2 Workers:** Groups (`@all`, `@idle`, `@codex`,
  `@claude`, `@antigravity`, ...) are Layer 1 Dictator-only fan-out addresses
  that reach the live Layer 2 workers of your Run. `@worktree:<id>` also reaches
  the Dictator coordinating in that workspace. Use groups only for deliberate
  fan-out.
- **Layer 2 Workers -> Layer 1 Dictator (star-only):** Dispatched Layer 2
  workers can only send `ask`, `worker_done`, or replies back to their Layer 1
  Dictator. Sending mail to sibling workers or calling `agent send` is refused,
  even after `worker_done`.
