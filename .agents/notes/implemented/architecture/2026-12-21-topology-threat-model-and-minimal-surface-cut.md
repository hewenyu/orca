# Agent Note: Two-Layer Topology Threat Model, Brand Gate, and Minimal Feature Cut

Status: implemented

## Problem

Adversarial review of the initial Phase 1 commits and refined product scope exposed three gaps:

1. **Overstated topology guarantees and honest-workflow leaks:** In this single-user local IDE, all local CLI calls share the profile runtime token (`reminted-worker-reporter.ts` documents the token as the trust boundary). Calling two-layer topology a cryptographic boundary oversold what local env attribution provides. Honest Layer 2 workers could also bypass guards after `worker_done` (once dispatch status left `pending`/`dispatched`), via `agent.send` or `agent.launch`, via omitted `--from` on plain-mail replies, or when `send-methods.ts` resolved target `routing.dispatchId` instead of the sender's dispatch.
2. **Harness autonomy and multi-instance clarity:** The two-layer constraint blocks only Orca orchestration nesting, never harness-native internal subagents. Roles stay decoupled from harness/model singletons so Layer 1 Dictator `agy` can launch independent Layer 2 `agy` worker instances concurrently with isolated sessions and state.
3. **Remaining brand leaks and unneeded upstream features:** Managed policy paths, macOS TCC prompt watch identifiers, renderer GitHub links, and Windows `publisherName` still referenced `stablyai/orca`. Product scope also narrowed to three agents (`antigravity`, `claude`, `codex`) without AI Provider Account Management or MCP Server Management.

## Decision

1. **Honest threat model and harness autonomy:** Two-layer topology in Orca Personal is a **coordination and consistency invariant for cooperative local agents**, not a cryptographic sandbox against a local process holding the runtime token. Guards block **Orca-layer orchestration nesting only**; each harness (`agy`, `Claude Code`, `Codex`) remains free to run its own native internal subagents inside a Layer 2 task while staying accountable to the Layer 1 Dictator.
2. **Same-harness multi-instance decoupling and wave-drain hot reload:** Roles are decoupled from harness/model singletons, so the same harness or slot backs both Layer 1 Dictator and independent Layer 2 worker instances concurrently. Concurrent Layer 2 dispatches are tracked in `inFlightWorkerDispatchIds`, and queued `.orca/orchestration.json` hot reloads activate once all in-flight workers in the current wave return without killing running workers.
3. **Closed honest-workflow topology leaks:**
   - `findDelegatedWorkerDispatchForIdentity` matches Layer 2 workers across both active and settled (`completed`, `failed`, `circuit_broken`) dispatches by `assignee_orca_session_id`, `assignee_handle`, and `assignee_pane_key`, using `process_incarnation` checks to prevent false positives on recycled panes.
   - `send-methods.ts` and `reply-access.ts` resolve strictly from sender identity (never target `routing.dispatchId`), match `orca_session_id:` addresses via `formatOrcaSessionAddress`, run before remote-attachment and `params.onClient` branches, and verify attested caller evidence even when `--from` is omitted on plain-mail replies.
   - `agent.send`, `agent.launch`, `agent.launchReplay`, `automation.*`, `terminal.*`, `worktree.create`, `agentSession.*`, `bots.*`, and remote `orchestration.ask` enforce [`phase1-surface-policy.ts`](../../../../src/shared/personal/phase1-surface-policy.ts) and two-layer topology checks, forwarding local terminal and session evidence via `orchestration-compatibility-envelope.ts` (covered by [`two-layer-mail-guard.test.ts`](../../../../src/main/runtime/rpc/methods/orchestration/messaging/two-layer-mail-guard.test.ts)).
4. **Minimal feature cut via policy boundaries:** [`phase1-surface-policy.ts`](../../../../src/shared/personal/phase1-surface-policy.ts) restricts supported agents to `PERSONAL_SUPPORTED_TUI_AGENTS` (`antigravity`, `claude`, `codex`) while keeping upstream `TuiAgent` union types intact, disables AI Provider Account Management (`aiProviderAccounts: false`) in favor of local harness credentials (`~/.claude`, `~/.codex`, local `agy`), and disables MCP Server Management (`mcpManagement: false`) while preserving harness-native MCP rendering and `orcad` readiness.
5. **Brand edges and mechanical gate:** Managed-policy paths (`com.hewenyu.orca.personal`, `HKLM\SOFTWARE\Policies\Hewenyu\OrcaPersonal`, `/etc/orca-personal/managed-policy.json`), macOS TCC prompt watching, repo/support URLs, and opt-in Windows `publisherName` (`ORCA_WINDOWS_PUBLISHER_NAMES`) are isolated from upstream. [`verify-personal-brand-isolation.mjs`](../../../../scripts/governance/verify-personal-brand-isolation.mjs) enforces this boundary in `check:governance` ([`package.json`](../../../../package.json)) and CI.

## Alternatives considered

- **Per-worker scoped RPC authentication tokens:** Would make two-layer topology a cryptographic boundary against env-stripping local processes, but requires minting, rotating, and threading per-dispatch tokens across PTYs, sidecars, and structured sessions. Rejected as disproportionate complexity for a single-user local IDE.
- **Deleting upstream agent, account, and MCP directories outright:** Would shrink the tree initially, but causes heavy merge conflicts on every `upstream/main` sync and breaks exhaustive `Record<TuiAgent, ...>` maps and `orcad` readiness gates. Rejected in favor of single-source-of-truth boundary gates in [`phase1-surface-policy.ts`](../../../../src/shared/personal/phase1-surface-policy.ts).
- **Hardcoding a personal Windows signing publisher:** Fork builds are not signed by Stably AI's SignPath/Azure certs and are often built unsigned locally. Making `publisherName` opt-in via `ORCA_WINDOWS_PUBLISHER_NAMES` avoids self-update signature rejections while preserving future signing support.

## Consequences

- Honest Layer 2 workers stay bound to Layer 2 across `worker_done`, `agent.send`, `agent.launch`, and plain-mail replies, while Layer 1 Dictator messages to `--to dispatch:<worker>` succeed.
- Layer 1 Dictator `agy` dispatches parallel isolated Layer 2 `agy`, `claude`, or `codex` instances, and each harness retains native internal subagent autonomy inside its task.
- Only `agy`, `Claude Code`, and `Codex` appear across the IDE; AI provider account management and MCP server management stay disabled without interfering with local harness credentials or MCP configs (see [`docs/architecture.md`](../../../../docs/architecture.md)).
- Upstream cherry-picks fail `check:governance` if upstream bundle IDs, repo URLs, or managed-policy/publisher strings regress outside the explicit allowlist (see [`docs/packaging-and-sync.md`](../../../../docs/packaging-and-sync.md)).
