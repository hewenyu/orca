import { placeUnshownLiveTerminalsBestEffort } from '../../runtime/terminal/adoption/unshown-live-terminal-placement'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { registerHeadlessPtyRuntime } from '../../ipc/pty/register-headless-runtime'
import { publishHeadlessRuntimeGraph } from '../../runtime/session-graph/headless-runtime-graph'
import { setAgentBrowserUseEnabledResolver } from '../../browser/browser-team-policy'
import { setGiteaApiBaseUrlResolver } from '../../gitea/auth-config'
import type { ServeOptions } from '../serve-launch/serve-options'
import { printServeReady } from '../serve-launch/main-process-serve'
import { installServeQuitHandling } from '../serve-launch/serve-quit-handling'
import { registerCliForHeadlessServe } from '../serve-launch/serve-cli-registration'
import { scheduleAllPendingHistoryTreeRemovals } from '../../pty/history/terminal-history-deletion'
import { mainProcessState as state } from '../main-process-state'
import { logStartupMilestone } from '../diagnostics/startup-diagnostics'
import { scheduleAgentLaunchRecordWarmup } from '../agent-accounts/agent-launch-record-warmup'
import { chatJournalHostServing } from './chat-journal-startup'
import { settleDesktopActivation } from './runtime-launch-activation'
import { setRepoRemoteClientNotifier } from '../../ipc/repos/repos-changed-notification'
import { startLazyFolderRepoGitUpgradeWatch } from '../../ipc/worktrees/listing/lazy-folder-repo-git-upgrade'

type RuntimeService = NonNullable<typeof state.core.runtime>

export async function launchServeMode(
  runtime: RuntimeService,
  runtimeRpc: OrcaRuntimeRpcServer,
  serveOptions: ServeOptions
): Promise<void> {
  // Headless serve has no first paint to prioritize; apply persisted proxy before relay/CLI/RPC fetchers.
  setAgentBrowserUseEnabledResolver(
    () => state.store?.getSettings().agentBrowserUseEnabled !== false
  )
  setGiteaApiBaseUrlResolver(() => state.store?.getSettings().giteaApiBaseUrl)
  await state.initialProxyApplicationReady
  // Give WSL registration brief migration time without letting slow repair hold all RPC readiness.
  logStartupMilestone('wsl-cli-barrier-start')
  await state.managedWslCliStartupBarrierReady
  logStartupMilestone('wsl-cli-barrier-resolved', {
    reconciliation: state.managedWslCliReconciliationStatus
  })
  // Headless PTYs must not use fallback before desktop activation swaps providers.
  await state.localPtyStartupReady
  await state.localPtyProviderStartupReady
  await registerHeadlessPtyRuntime(
    runtime,
    undefined,
    () => state.store!.getSettings(),
    undefined,
    state.store!,
    undefined
  )
  await runtime.refreshRestoredOrchestrationAuthority()
  await runtime.reconcileLegacyWorkerTerminals()
  runtime.startupWorkerAuthority.finish()
  void runtime.reportWorkerStopsAcrossRestartOnce()
  // Main places unshown live terminals before any client attaches.

  await placeUnshownLiveTerminalsBestEffort(runtime)

  publishHeadlessRuntimeGraph(runtime)
  await runtimeRpc.start().catch((error) => {
    console.error('[runtime] Failed to start headless RPC transport:', error)
    throw error
  })
  scheduleAgentLaunchRecordWarmup(null)
  settleDesktopActivation()
  installServeQuitHandling()
  await registerCliForHeadlessServe()
  // Headless automation cannot wait for a renderer that never opens.
  state.core.automations?.start()
  // No window attaches here, so wire paired-client repo notifications and the Folder-to-Git upgrade watch
  // that desktop starts with its window; otherwise Folder projects with a .git never upgrade (#59360).
  setRepoRemoteClientNotifier(runtime)
  startLazyFolderRepoGitUpgradeWatch(state.store!, null)
  // Arm history-removal GC without a window so interrupted serve deletions do not leak until desktop launch.
  void scheduleAllPendingHistoryTreeRemovals()
  await printServeReady(serveOptions)
  chatJournalHostServing()
}
