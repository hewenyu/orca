# Agent Note: Layer 1 Leader + Frontline Workers Schema v2, Phase 1 Surface Cleanup, and Packaging Slim-Down

Status: implemented
Date: 2026-12-23
Area: architecture

## Problem

After Sunshine's initial fork, rebrand, and Kiln macOS release pipeline landed, three structural issues remained:

1. **Out-of-scope upstream surfaces still ran and cluttered the product:** Computer Use (plus its Swift helper `Sunshine Computer Use.app`), Automations, Bots / Bot Group Rooms / External Connectors (`slack`, `lark`, `google`, `webhooks`), and `claude-teams` tmux spawning stayed reachable across RPC, IPC, CLI, startup observers, and UI. `claude-teams` also bypassed Sunshine's strict two-layer topology by spawning nested panes outside Sunshine orchestration. Meanwhile, the Hook Server still ingested events for unsupported upstream agents.
2. **Oversized macOS `arm64` bundles and slow CI releases:** Release builds still packaged ~110+ MB of unreachable assets (`orcad-template`, `relay`, `mobile-web`, `agent-browser`, `serve-sim`/`inspect-webkit`, `Sunshine Computer Use.app`, and all six platforms of `ripgrep`) and ran `mobile/` installs, `pinned-node-downloads.mjs`, and `verify:computer-native` during Kiln release jobs.
3. **Rigid v1 orchestration config and manual Leader prompting:** Global-only slots plus `schemaVersion: 1` `.orca/orchestration.json` (`dictatorSlotId`, `workerBindings`, mandatory `workflow` steps) forced users to maintain a rigid step graph even for ad-hoc delegation, gave slots only decorative model labels rather than a real optional `model`, and required manually pasting Frontline Worker duties into the Leader chat.

## Decision

1. **Unified schema v2 Global Default + Per-Project Override (`Leader` + `Frontline Workers`):**
   - Reframe the two-layer topology around strictly 1 **Layer 1 Leader** and N **Layer 2 Frontline Workers** (`AgentSlotRole: 'leader' | 'worker'`, preserving legacy `isDictator` / `dictatorSlotId` compatibility where needed).
   - `GlobalSettings.personalAgentSlots` defines the global default team. Repo-local `.orca/orchestration.json` (`schemaVersion: 2`) stores `slots[]` directly with optional `workflow[]`; when present it supersedes global defaults, and when absent `resolveEffectiveOrchestrationRoster()` falls back seamlessly to global defaults. Legacy v1 files upgrade in-memory via `upgradeLegacyV1RepoConfig()`.
   - Each slot supports an optional real `launchConfig.model` (blank/omitted -> harness default, never passing `--model`).
   - Structured Layer 1 Leader sessions automatically receive the effective roster, Frontline Worker duties, and dispatch hints via `resolveLeaderSessionInstructions()` (never injected into Layer 2 workers). `resolveProjectDefaultLeaderLaunch()` provides the default Leader launch config, and `resolveLocalWorkerSlotStart()` resolves explicit `slotId` to `agent` + optional `model` without guessing across same-harness slots when `slotId` is omitted.
2. **Phase 1 surface cleanup and Hook Server filtering:**
   - Add `computerUse: false`, `automations: false`, `bots: false`, and `claudeAgentTeams: false` to `PERSONAL_PHASE1_SURFACES` (`src/shared/personal/phase1-surface-policy.ts`) and gate RPCs, IPCs, startup services, CLI commands (`src/cli/arguments/phase1-stripped-cli-commands.ts`), and renderer UI consistently with `phase1_surface_disabled`.
   - Filter Hook Server ingest and spool replay (`server-ingest-normalization.ts`) to `PERSONAL_SUPPORTED_TUI_AGENTS` (`antigravity`, `claude`, `codex`) while keeping `agy` native `/swarm` internal subagent tracking intact.
3. **macOS `arm64` packaging slim-down and Kiln release caching:**
   - Remove `orcad-template`, `relay`, `mobile-web`, `agent-browser`, `serve-sim`/`inspect-webkit`, and `Sunshine Computer Use.app` from desktop packaging (`config/electron-builder.config.cjs`, `config/packaged-runtime-node-modules.cjs`, `config/scripts/native-build/composition/build-native-for-platform.mjs`), keeping `ssh2`/`tweetnacl` while rebuilt `out/main` chunks still statically import them, and ship target-only `ripgrep` via `bundledRipgrepExtraResourcesForPlatform()`.
   - Remove `mobile/` install, `pinned-node-downloads.mjs`, and `verify:computer-native` from Kiln release, add `electron-cache` + `node-gyp-cache` to Kiln `toolcache`, and mirror Electron downloads via `npmmirror.com` with upstream GitHub fallback.

## Alternatives considered

1. **Keep `schemaVersion: 1` (`dictatorSlotId` + `workerBindings` + mandatory `workflow`) and add project overrides on top:** Rejected because forcing users to map global slot IDs to a second `workerBindings` layer and write a mandatory step list created needless friction for daily interactive Leader -> Frontline Worker collaboration.
2. **Infer worker `model` automatically by matching `agent` against roster slots when `slotId` is omitted:** Rejected because Sunshine explicitly supports same-harness multi-instance decoupling (multiple `claude` or `agy` slots with different models); guessing by harness would silently pick the wrong slot.
3. **Hard-delete all upstream Computer Use, Automations, Bots, and Mobile source directories:** Rejected because bulk deletions break selective `git cherry-pick` syncs from `upstream/main`. Gating runtime surfaces through `PERSONAL_PHASE1_SURFACES` while stripping their packaged binaries achieves both zero runtime exposure and low sync conflict cost.
4. **Keep universal 6-platform `ripgrep` and `orcad-template` bundled for hypothetical future remote SSH:** Rejected because remote pairing/dispatch is out of Phase 1 scope, so shipping unused foreign binaries wasted ~110+ MB on every download and slowed signing/notarization.

## Consequences

- Every repository gets working two-layer orchestration out of the box via global defaults, can override its Leader and Frontline Workers cleanly in `.orca/orchestration.json` (schema v2), and automatically briefs the Leader on its workers' duties.
- Stripped surfaces (`computerUse`, `automations`, `bots`, `claudeAgentTeams`) have zero active background services, UI chrome, or CLI entrypoints, while upstream `git cherry-pick` remains viable.
- Packaged macOS `arm64` builds are ~110+ MB smaller and Kiln releases avoid redundant mobile installs, pinned-node downloads, and uncached Electron/node-gyp fetches.
