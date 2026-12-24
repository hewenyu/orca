# Agent Note: Tier 1 Feature Strip and macOS-Only Physical Source Demolition

Status: implemented
Date: 2026-12-24
Area: architecture

## Problem

After Sunshine's initial two-layer orchestration overhaul and packaging slim-down, two structural drags remained:

1. **Five non-core upstream features still shipped in UI, dependencies, and runtime bundles:** External Task Integrations (`Integrations` / `Tasks` / `Linear` / `TaskPage`, 1.2 MB chunk), Plugin System (`Plugins`, bundled plugin resources, `orca-plugin-authoring` skill), Built-in Voice / Whisper (`Voice` settings, `transcribe-cpp` 12.8 MB native payload), `Stats` page + dead cloud Privacy/Diagnostics toggles, and heavy non-code media viewers (`heic-to` 3.1 MB + `pdfjs-dist` / `PdfViewer` 611 KB + `packed-workers-pdf` 1.7 MB).
2. **Large disabled upstream directories remained in the source tree:** Keeping disabled subsystems behind feature flags alone left ~920k+ lines of dead code (`browser`, `browser-pane`, `bots`, `lark`, `telegram`, `composio`, `google`, `webhooks`, `external-conversations`, `connector-cloud`, `pi`, 34 dropped agent adapters, `rate-limits`, `managed-server`, `ssh`, and Windows/WSL machinery) slowing native TypeScript checks, Rolldown bundling, and AI context reading.

## Decision

The owner decided to treat Sunshine as an independent, long-term self-maintained **macOS-only multi-agent collaboration base** (`agy` / `Claude Code` / `Codex`), authorizing both Tier 1 feature removals and Wave 2 physical source deletions:

1. **Wave 1 (Tier 1 Feature & Heavy Dependency Strip):**
   - Added `externalTaskIntegrations`, `plugins`, `voiceDictation`, `statsPage`, and `telemetryAndCloudDiagnostics` (`false`) to `PERSONAL_PHASE1_SURFACES` and added `integrations`, `tasks`, `linear`, `plugins`, `voice`, `stats`, and `privacy` to `STRIPPED_SETTINGS_SECTION_IDS`.
   - Renamed Settings `Chat & voice` (`聊天与语音`) cleanly to `Chat` (`聊天`), removed `TaskPage` and `PluginsPage` lazy imports, removed `orca-plugin-authoring` bundled skill & generator (preserving add-only `released-digests.json`), and removed `heic-to`, `pdfjs-dist`, and `transcribe-cpp` from `package.json` / `pnpm-lock.yaml` / packaging.
   - Added `.heic`/`.heif` to `NON_IMAGE_BINARY_EXTENSIONS` and an uncompressed ASCII `.pdf` binary safeguard so `.pdf` and `.heic` fall back cleanly to binary preview + "Open with default app".
   - Fixed `config/scripts/desktop-distribution/macos/finalize-mac-release-artifacts.mjs` to stop requiring deleted `Sunshine Computer Use.app` and `agent-browser` helpers.
2. **Wave 2 (Incremental Physical Source Demolition in Four Verified Batches):**
   - **Batch 2-1 (Connectors & Bots):** Physically deleted `lark`, `telegram`, `composio`, `google`, `webhooks`, `external-conversations`, `connector-cloud`, `imessage`, `local-connectors`, eval suites, and 777 of 781 files in `src/main/bots` (extracting `profile-state-root.ts`, `chat-status-line.ts`, `runtime-chat-host.ts`, `owner-only.ts`, and `workspace-cleanup-file-path-containment.ts`).
   - **Batch 2-2 (Embedded Browser):** Physically deleted `src/main/browser`, `src/renderer/src/components/browser-pane`, `runtime/browser`, `browser-host`, `orcad/browser-providers`, `ipc/browser`, `rpc/methods/browser`, `browser-passwords`, and `desktop-browser-bridge` (extracting macOS trackpad history swipe, network proxy source, `src/main/document-preview/` for Native Chat HTML visuals, and tiny drag/focus helpers; dropping `main-lazy-browser` and `browser-workspace-pane` chunks completely).
   - **Batch 2-3 (Unused Agents & ACP Dialects):** Physically deleted `src/main/pi`, 30 dropped agent dirs, 4 companion account/usage dirs, and all non-Antigravity dialects in `src/main/acp/acp-dialects/` while keeping `src/main/acp/` core + `antigravity` dialect and `claude`/`codex` elicitation helpers (extracting `sqlite-schema-helpers.ts` and `process-identity-sweep.ts`).
   - **Batch 2-4 (macOS-Only Infra):** Physically deleted `src/main/rate-limits`, `src/main/managed-server`, `src/main/ssh`, `src/main/ipc/ssh`, `src/main/ipc/wsl`, `src/main/persistence/moving-wsl-projects`, and `wsl-transcript-fs-process-entry`, dropped `ssh2` from packaged runtime deps (0 bare imports), extracted `claude-oauth-credentials.ts`, `antigravity-version-constants.ts`, `codex-rpc-rate-limit-mapper.ts`, `managed-event-window.ts`, and `ssh-g-config-resolution.ts`, and gutted `src/main/wsl/` (~98% deleted) to 14 tiny pure macOS pass-through stubs.

## Alternatives considered

- **Keep all disabled upstream directories behind feature flags only:** Preserves zero-conflict bulk upstream cherry-picks, but keeps ~920k+ lines of dead code in typechecks, builds, and agent context. Rejected because Sunshine is now maintained as an independent macOS-only multi-agent base.
- **Delete `src/main/acp/` completely:** Rejected because `src/main/antigravity/` (21 files) and `claude`/`codex` elicitation helpers directly depend on ACP core and `antigravity-dialect`. Pruning only non-Antigravity dialects preserves all 3 supported harnesses cleanly.
- **Edit all 427 core macOS callers of `src/main/wsl/` at once:** High regression risk across core filesystem, Git, worktree, and agent launch paths for negligible savings over gutting `src/main/wsl/` to 14 tiny macOS pass-through stubs (1,128 lines total). Deferred to future opportunistic cleanup.

## Consequences

- Physically removed ~5,600 files (~920,000+ lines) and dropped `heic-to`, `pdfjs-dist`, `transcribe-cpp`, `ssh2`, `TaskPage`, `PdfViewer`, `packed-workers-pdf`, `main-lazy-browser`, and `browser-workspace-pane` from packaged macOS bundles.
- Cut full native TypeScript verification time across `node`/`web`/`cli` and reduced `packed-backend` from 8.8 MB to 6.9 MB while keeping `agy`, `Claude Code`, `Codex`, strict two-layer orchestration, Git/Diff/PR checks, Native Chat HTML visuals, and macOS trackpad swipe navigation intact.
- Future upstream `cherry-pick`s touching deleted browser, bot, connector, dropped-agent, SSH, or WSL paths will intentionally conflict and should be skipped rather than re-introduced.
