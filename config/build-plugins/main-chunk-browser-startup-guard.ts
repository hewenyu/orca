import type { Rollup } from 'vite'
import {
  AGENT_SESSION_STARTUP_RPC_ROOT_SUFFIXES,
  BACKEND_READY_BOOT_ROOT_SUFFIXES,
  DESKTOP_BOOT_ROOT_SUFFIXES,
  DESKTOP_DEFERRED_STARTUP_ROOT_SUFFIXES,
  ORCHESTRATION_DB_ROOT_SUFFIXES,
  PLUGIN_CATALOG_ROOT_SUFFIXES,
  PLUGIN_STARTUP_ROOT_SUFFIXES,
  PRE_READY_LEAF_ROOT_SUFFIXES,
  WORKSPACE_CLEANUP_RUNNER_ROOT_SUFFIXES,
  WSL_STARTUP_ROOT_SUFFIXES
} from './main-chunk-classification-rules'
import { collectChunkClosure } from './main-chunk-isolation-guard'
import { normalizeModulePath } from './main-chunk-entry-groups'

const PREVIEW_MODULES = [
  '/src/main/window/security/document-preview-host.ts',
  '/src/main/browser/document-preview/doc-preview-guest-policy.ts',
  '/src/main/browser/document-preview/doc-preview-protocol.ts',
  '/src/main/ipc/doc-preview-grant-ipc.ts'
] as const

const RETIRED_MODULES = [
  '/src/main/browser/hub/browser-hub.ts',
  '/src/main/browser/guest-lifecycle/manager/browser-manager.ts',
  '/src/main/browser/sessions/profiles/browser-session-registry.ts',
  '/src/main/ipc/browser/browser.ts'
] as const

export function assertDocumentPreviewOutOfPreWhenReady(
  preWhenReadyChunks: readonly Rollup.OutputChunk[]
): void {
  for (const chunk of preWhenReadyChunks) {
    const hub = Object.keys(chunk.modules)
      .map(normalizeModulePath)
      .find((id) => PREVIEW_MODULES.some((suffix) => id.endsWith(suffix)))
    if (hub) {
      throw new Error(
        `[main-chunk-budget-guard] "src/${hub.split('/src/').pop()}" entered the synchronous ` +
          `startup closure via "${chunk.fileName}". Reach it through ` +
          `a dynamic import.`
      )
    }
  }
}

const IDLE_ROOTS = [
  ...PRE_READY_LEAF_ROOT_SUFFIXES,
  ...BACKEND_READY_BOOT_ROOT_SUFFIXES,
  ...DESKTOP_BOOT_ROOT_SUFFIXES,
  ...DESKTOP_DEFERRED_STARTUP_ROOT_SUFFIXES,
  ...PLUGIN_STARTUP_ROOT_SUFFIXES,
  ...PLUGIN_CATALOG_ROOT_SUFFIXES,
  ...AGENT_SESSION_STARTUP_RPC_ROOT_SUFFIXES,
  ...ORCHESTRATION_DB_ROOT_SUFFIXES,
  ...WORKSPACE_CLEANUP_RUNNER_ROOT_SUFFIXES,
  ...WSL_STARTUP_ROOT_SUFFIXES,
  '/src/main/ipc/ssh/ssh-host-server-on-connect-wiring.ts',
  '/src/main/updater/releases/remote-server-release-policy.ts',
  '/src/main/hang-watchdog/unrecovered-stall-report.ts',
  '/src/main/hang-watchdog/previous-native-hang-telemetry.ts',
  '/src/main/updater/windows-bridge-onehop/startup.ts',
  '/src/main/skills/transaction-state/skill-transaction-startup-recovery.ts',
  '/src/main/plugins/catalog/required-team-plugin-installation.ts',
  '/src/main/plugins/catalog/plugin-marketplace-stale-refresh.ts',
  '/src/main/ipc/register-core-handlers/register-core-handlers.ts',
  '/src/main/ipc/wsl/wsl-move-driver-wiring.ts',
  '/src/main/ipc/wsl/lazy-wsl-drive-project-handlers.ts'
]

const IDLE_CHUNKS = new Set([
  'index',
  'backend-entry',
  'main-startup',
  'main-lazy-wsl-startup',
  'main-lazy-wsl-ipc',
  'main-lazy-remote',
  'main-lazy-workspace',
  'main-lazy-misc',
  'main-lazy-plugins',
  'main-lazy-codex-session-backfill',
  'packed-backend-lazy-agent-cli-update'
])

export function assertIsolatedDocumentPreview(byFileName: Map<string, Rollup.OutputChunk>): void {
  const missing = new Set<string>(PREVIEW_MODULES)
  for (const chunk of byFileName.values()) {
    const ids = Object.keys(chunk.modules).map(normalizeModulePath)
    const retired = RETIRED_MODULES.find((suffix) => ids.some((id) => id.endsWith(suffix)))
    if (retired) {
      throw new Error(`Embedded browser module ${retired} is not part of the desktop build`)
    }
    for (const suffix of PREVIEW_MODULES) {
      if (!ids.some((id) => id.endsWith(suffix))) {
        continue
      }
      if (chunk.name !== 'main-lazy-browser') {
        throw new Error(
          `[main-chunk-budget-guard] "${suffix}" landed in "${chunk.fileName}" instead of main-lazy-browser.`
        )
      }
      missing.delete(suffix)
    }
    if (
      IDLE_CHUNKS.has(chunk.name) ||
      ids.some((id) => IDLE_ROOTS.some((suffix) => id.endsWith(suffix)))
    ) {
      if (
        collectChunkClosure(chunk, byFileName, false).some(
          (dep) => dep.name === 'main-lazy-browser'
        )
      ) {
        throw new Error(
          `[main-chunk-budget-guard] Startup chunk "${chunk.fileName}" statically reaches main-lazy-browser. Load previews on demand.`
        )
      }
    }
  }
  if (missing.size > 0) {
    throw new Error(
      `[main-chunk-budget-guard] Missing document preview modules: ${[...missing].join(', ')}`
    )
  }
}
