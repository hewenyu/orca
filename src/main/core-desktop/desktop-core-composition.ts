import { join } from 'node:path'
import type { DesktopCore } from './desktop-core'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { startDesktopAgentHooks } from '../agent-hooks/installation/managed-agent-hook-startup'
import { shouldInstallManagedHooks } from '../startup/configure-process'
import { installFirstWorkRenameHookSubscription } from '../agent-hooks/first-work/first-work-rename-hook-subscription'
import { installAgentTurnWorktreeActivity } from '../agent-hooks/runtime/agent-turn-worktree-activity'
import { firstWorkRenameDeps } from '../agent-hooks/first-work/first-work-rename-runtime'
import { initializeDesktopKeybindings } from '../startup/desktop-keybindings'
import {
  initializeMainProcessRuntime,
  configureRuntimeServices
} from '../startup/runtime-startup/main-process-runtime-service'
import { desktopAutomationService } from './deferred-automation-service'
import { createRendererShutdownCheckpointService } from './renderer-shutdown-checkpoint-service'
import { setupMainProcessPlugins } from '../startup/plugin-startup/lazy-main-process-plugins'
import { prepareWorktreeRemovalsForStore } from '../workspaces/removal/worktree-removal-records-load'
import {
  registerDeferredDesktopCoreServices,
  scheduleDeferredMaintenance,
  startDeferredProviderSync,
  WORKTREE_TRASH_SWEEP_FALLBACK_MS
} from './desktop-core-deferred-maintenance'
import { logStartupMilestone } from '../startup/diagnostics/startup-diagnostics'
import { repairDuplicatePtyPanesOnStart } from '../runtime/terminal/identity/moved-pane-owner-rekey'
import { agentHookServer } from '../agent-hooks/server/agent-hook-server'
import { installHookStatusSessionTabsRepublish } from '../agent-hooks/runtime/hook-status-session-tabs-republish'
import { installRepoMaintenanceIdleGate } from '../workspaces/catalog/repo-maintenance-idle-gate'
import { recoverPendingSkillTransactionsLazy } from '../skills/transaction-state/lazy-skill-transaction-startup-recovery'
import { StatsCollector } from '../stats/collector'
import { feedAgentSessionStats } from '../stats/agent-session-stats-feed'
import { feedPRRefreshStats } from '../stats/pr-refresh-stats-feed'

import type {
  DesktopCoreComposition,
  DesktopCoreNative,
  DesktopCorePaths
} from './desktop-core-composition-types'
import { loadOrchestrationDbClassIfPresent } from '../runtime/orchestration/db/orchestration-db-class'
export type { DesktopCoreComposition, DesktopCoreNative, DesktopCorePaths }

function startCoreObservers(core: DesktopCore, store: Store, deps: DesktopCoreComposition): void {
  const { native, paths } = deps
  core.uninstallRepoMaintenanceIdleGate = installRepoMaintenanceIdleGate({
    isQuitting: native.isQuitting,
    isOnBatteryPower: native.isOnBatteryPower,
    subscribeBattery: native.subscribeBattery,
    getWorkingAgentCount: native.getWorkingAgentCount,
    getActiveAgentWorktreeIds: native.getMaintenanceActiveWorktreeIds,
    getRepoPathById: (repoId) => store.getRepo(repoId)?.path
  })
  core.uninstallHookStatusRepublish = installHookStatusSessionTabsRepublish(
    agentHookServer,
    () => core.runtime
  )
  core.skillTransactionRecovery = recoverPendingSkillTransactionsLazy(
    join(paths.userData, 'skill-installs')
  )
  void core.skillTransactionRecovery
    .then((report) => {
      const { scanned, recovered, failures, truncated } = report as {
        scanned: number
        recovered: number
        failures: { code: string }[]
        truncated: boolean
      }
      if (scanned || failures.length || truncated) {
        console.info('[skills] startup transaction recovery:', {
          scanned,
          recovered,
          failures: failures.map((failure) => failure.code),
          truncated
        })
      }
    })
    .catch((error) => console.warn('[skills] startup transaction recovery failed:', error))
  core.stats = new StatsCollector()
  feedAgentSessionStats(core.stats, agentHookServer)
  feedPRRefreshStats(core.stats, () => store.getRepos())
}

function startEmulatorBridge(core: DesktopCore, runtime: OrcaRuntimeService): void {
  // Only Orca-managed emulator helpers belong to workspaces; external serve-sim stays independent. macOS capability gates live in CLI/runtime.
  runtime.setEmulatorBridgeLoader(async () => {
    const { EmulatorBridge } = await import('../emulator/emulator-bridge')
    const bridge = new EmulatorBridge()
    core.emulatorBridge = bridge
    return bridge
  })
}

/** Composes the desktop application core into `core`, in startup order, over the opened profile Store. */
export async function composeDesktopCore(
  core: DesktopCore,
  deps: DesktopCoreComposition
): Promise<void> {
  const { store, paths, native } = deps
  // Load interrupted deletion records before listings so first paint shows Deleting.
  await prepareWorktreeRemovalsForStore(store)
  native.startObservers()
  startCoreObservers(core, store, deps)
  initializeDesktopKeybindings(core, {
    store,
    homePath: paths.home
  })
  await loadOrchestrationDbClassIfPresent(store)
  const runtime = initializeMainProcessRuntime(core, {
    store,
    stats: core.stats!,
    userDataPath: paths.userData,
    isPackaged: paths.isPackaged,
    servedOrcaProfileId: native.servedOrcaProfileId(),
    desktopHost: native.desktopHost,
    awaitLocalPtyProviderStartup: deps.awaitLocalPtyProviderStartup,
    registerCleanup: deps.registerCleanup
  })
  if (!native.isServeMode()) {
    // Converted only by the desktop quit.
    runtime.allowOrchestrationDbConversion()
  }
  core.rendererCheckpoint = createRendererShutdownCheckpointService(
    store,
    (session) => runtime.quitResumeRecordsFor(session),
    (session, partition) => runtime.shutdownReconnectFactsFor(session, partition),
    {
      ownerOf: (workspace) => runtime.windowOwnership.ownerOf(workspace),
      shareOf: (windowKey, workspace) => runtime.windowOwnership.shareOf(windowKey, workspace),
      updateWindowView: (key, update) => runtime.windowOwnership.updateWindowView(key, update),
      hasSecondaryClaims: () => runtime.windowOwnership.hasSecondaryClaims(),
      runtimeRehydration: runtime.windowOwnership.runtimeRehydration
    }
  )
  core.automations = desktopAutomationService({
    store,
    runtime,
    allowRemoteHostScheduling: false,
    isHostQuitting: () => native.isQuitting()
  })
  configureRuntimeServices(runtime, store)
  installFirstWorkRenameHookSubscription(firstWorkRenameDeps(store, runtime))
  installAgentTurnWorktreeActivity()
  await setupMainProcessPlugins(core, store)
  startEmulatorBridge(core, runtime)
  const { promise: providerMaintenanceReady, resolve: releaseProviderMaintenance } =
    Promise.withResolvers<void>()
  registerDeferredDesktopCoreServices(runtime, store, native.isQuitting, providerMaintenanceReady)
  scheduleDeferredMaintenance(runtime, store, deps, () => releaseProviderMaintenance())
  native.startThemeAndSpeech(WORKTREE_TRASH_SWEEP_FALLBACK_MS)
  startDeferredProviderSync(providerMaintenanceReady, deps)
  // Register launch reconciliation now; defer background probes and scratch cleanup until first paint.
  startDesktopAgentHooks({
    store,
    providerMaintenanceReady,
    isPackaged: paths.isPackaged,
    installManagedHooks: shouldInstallManagedHooks(!paths.isPackaged),
    isQuitting: native.isQuitting,
    resolveCodexAccountHomes: () => [],
    resolveCodexLaunchHome: () => null
  })
  native.startCrashObservers()
  // Await duplicate-pane repair behind queued writes; all later phases must read the repaired tree.
  await repairDuplicatePtyPanesOnStart(store, runtime)
  logStartupMilestone('services-initialized')
}
