# Agent Note: Two-Layer Topology Threat Model, Brand Gate, and Minimal Feature Cut

Status: implemented
Date: 2026-12-21
Owners: personal-two-layer-ide, personal-brand-and-packaging

## Problem

An adversarial review of the initial Phase 1 commits and refined product requirements exposed three gaps:

1. **Overstated topology guarantees and honest-workflow leaks:** In this single-user local IDE, all local CLI invocations share the profile runtime token (`reminted-worker-reporter.ts` documents the runtime token as the trust boundary). Describing two-layer topology as a cryptographic security boundary oversold what local env-based attribution guarantees. Honest Layer 2 workers could also bypass guards after `worker_done` (once dispatch status left `pending`/`dispatched`), via `agent.send` / `agent.launch`, via omitted `--from` on plain-mail replies, or when `send-methods.ts` resolved the target `routing.dispatchId` instead of the sender's own dispatch.
2. **Harness autonomy and multi-instance clarity:** The two-layer constraint must block only Orca orchestration nesting (never harness-native internal subagents), and roles must stay decoupled from harness/model singletons so Layer 1 Dictator `agy` can launch independent Layer 2 `agy` worker instances concurrently with isolated sessions and state.
3. **Remaining brand leaks and unneeded upstream features:** Managed policy paths, macOS TCC prompt watch identifiers, renderer GitHub links, and Windows `publisherName` still referenced `stablyai/orca`. Product scope also narrowed to keep only three agents (`antigravity`, `claude`, `codex`) and remove AI Provider Account Management and MCP Server Management.

## Decision

1. **Define the honest threat model and harness-autonomy boundary:** Two-layer topology in Orca Personal is a **coordination and consistency invariant for cooperative local agents**, not an adversarial sandbox against deliberate `--from` spoofing or env stripping by a local process holding the runtime token. The guard blocks **Orca-layer orchestration nesting only**; each harness (`agy`, `Claude Code`, `Codex`) remains free to use its own native internal subagents inside a single Layer 2 task as a black-box implementation while staying solely responsible to the Layer 1 Dictator.
2. **Decouple roles from harness/model singletons:** Same harness and even the same slot/model may back both Layer 1 Dictator and independent Layer 2 worker roles (for example, Layer 1 Dictator `agy` launching an independent Layer 2 Aesthetic `agy` instance). Concurrent Layer 2 dispatches are tracked via `inFlightWorkerDispatchIds`, activating queued `.orca/orchestration.json` hot-reloads once the in-flight wave drains without killing running workers.
3. **Close honest-workflow topology leaks:**
   - Identify Layer 2 workers across both active and settled (`completed`, `failed`, `circuit_broken`) dispatches via `findDelegatedWorkerDispatchForIdentity` (matching `assignee_orca_session_id`, `assignee_handle`, and `assignee_pane_key`, with `process_incarnation` checks preventing false positives on recycled panes).
   - Resolve `send-methods.ts` and `reply-access.ts` strictly from sender identity (never target `routing.dispatchId`), use `formatOrcaSessionAddress` (`orca_session_id:`), enforce before remote-attachment branches and `params.onClient`, and verify attested caller evidence even when `--from` is omitted on plain-mail replies.
   - Enforce `PERSONAL_PHASE1_SURFACES.workerToWorkerChat` on `agent.send` and `nestedLayer3Orchestration` on both `agent.launch` and `agent.launchReplay`, forwarding local terminal and session evidence in `orchestration-compatibility-envelope.ts`. Unit tests in `two-layer-mail-guard.test.ts` cover `orchestration.send`, `replyAccess`, settled worker fences, `agent.send`, `agent.launch`, `automation.*`, `terminal.*`, `worktree.create`, `agentSession.*`, `bots.*`, and remote `orchestration.ask`.
4. **Cut non-core features via policy boundaries:**
   - Restrict catalogs, PATH detection, CLI parsers, structured runtimes, and UI pickers to `PERSONAL_SUPPORTED_TUI_AGENTS` (`antigravity`, `claude`, `codex`) while keeping upstream `TuiAgent` union types intact.
   - Disable AI Provider Account Management (`aiProviderAccounts: false`) across UI, quota polling, RPC/CLI, and launch env routers while falling back cleanly to `~/.claude`, `~/.codex`, and local `agy` (preserving Codex status hooks and `orcadFeatureReadiness().open('accounts')`).
   - Disable MCP Server Management (`mcpManagement: false`) across Settings, Project Settings, composer `/mcp`, RPC/CLI, launch injection, and `startMcpAgentFileSync` while keeping harness-native MCP tool/app rendering intact.
5. **Close brand edges and add a permanent governance gate:**
   - Isolate managed-policy paths (`com.hewenyu.orca.personal`, `HKLM\SOFTWARE\Policies\Hewenyu\OrcaPersonal`, `/etc/orca-personal/managed-policy.json`), remove upstream bundle IDs from `macos-tcc-prompt-watch.ts`, repoint repo/support URLs to `PERSONAL_BRAND.releaseRepo`, and make Windows `publisherName` opt-in via `ORCA_WINDOWS_PUBLISHER_NAMES`.
   - Add `scripts/governance/verify-personal-brand-isolation.mjs` to `check:governance` and `.github/workflows/governance.yml`.

## Consequences

- Honest Layer 2 workers remain bound to Layer 2 across `worker_done`, `agent.send`, `agent.launch`, and plain-mail replies, while Layer 1 Dictator messages to `--to dispatch:<worker>` work reliably.
- Layer 1 Dictator `agy` can dispatch parallel isolated Layer 2 `agy` / `claude` / `codex` instances, and each harness retains full native subagent autonomy inside its own task.
- Only `agy`, `Claude Code`, and `Codex` appear across the IDE; AI provider account management and MCP server management are absent from UI, RPC, and background sync without interfering with local harness credentials or MCP configs.
- Upstream syncs fail `check:governance` if `com.stablyai.orca`, `stablyai/orca`, or upstream managed-policy/publisher strings regress outside the explicit allowlist.

## Alternatives considered

- **Per-worker scoped RPC authentication tokens:** Would make two-layer topology a cryptographic boundary against env-stripping local processes, but requires minting, rotating, and threading per-dispatch tokens across PTYs, sidecars, and structured sessions. Rejected as disproportionate complexity for a single-user local IDE.
- **Deleting upstream agent, account, and MCP directories outright:** Would shrink the tree initially, but causes heavy merge conflicts on every `upstream/main` sync and breaks hundreds of exhaustive `Record<TuiAgent, ...>` maps and `orcad` readiness gates. Rejected in favor of single-source-of-truth boundary gates in `phase1-surface-policy.ts`.
- **Hardcoding a personal Windows signing publisher:** Fork builds are not signed by Stably AI's SignPath/Azure certs and are often built unsigned locally. Making `publisherName` opt-in via `ORCA_WINDOWS_PUBLISHER_NAMES` avoids self-update signature rejections while preserving future signing support.

## References

- [Orca Personal Architecture](../../../../docs/architecture.md)
- [Packaging and Upstream Sync](../../../../docs/packaging-and-sync.md)
