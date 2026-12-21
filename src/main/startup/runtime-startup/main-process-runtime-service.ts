import { wireGitHubIssueLinkTitleFill } from '../../github/workspace-links/github-issue-link-title-wiring'
import {
  applySessionSearchSettingsChange,
  installChildSessionSearchService
} from '../../ai-vault-search/session-search-enablement'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { sessionSearchScopeCatalogFromStore } from '../../ai-vault-search/scope/session-search-store-scope-catalog'
import { getCanonicalUserDataPath } from '../../persistence/loading-store/user-data-path'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { setWindowOwnershipReader } from '../../runtime/window-ownership/window-ownership-reader'
import { clearProviderPtyState } from '../../ipc/pty/provider/state-cleanup'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import { loadAgentSessionClaimSigner } from '../../runtime/agent-session/ownership/agent-session-claim-identity'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import type { Store } from '../../persistence/loading-store/store'
import type { StatsCollector } from '../../stats/collector'
import type { DesktopCore } from '../../core-desktop/desktop-core'
import {
  daemonOwnsFreshPersistentPtys,
  canRecoverPersistentLocalPtys
} from '../../daemon/providers/lifecycle/daemon-provider-state'
import { recordObservedAgentStatusPaneIdentity } from '../../runtime/terminal/identity/agent-status-observed-pane-identity'
import { bindTerminalPaneStatusLifecycle } from '../../ipc/pty/pane/terminal-pane-status-lifecycle'
import { startAgentStateRulesLiveUpdates } from '../../runtime/agent-state-rules/agent-state-rules-live-update'
import { recordDurableCrashBreadcrumb } from '../../crash-reporting/breadcrumbs/durable-crash-breadcrumb'
import { installLegacyJournalRetirementReporting } from '../../native-chat/agent-session-journal/journal-legacy-retirement-reporting'
import type { RuntimeDesktopHostPorts } from '../../backend/runtime-desktop-host-ports'
import {
  attachSharedRuntimeHostPorts,
  bindSharedRuntimeAgentHooks,
  configureSharedCloudServices,
  createSharedOrcaRuntime
} from '../../backend/shared-runtime-construction'

export type DesktopRuntimeServiceDeps = {
  store: Store
  stats: StatsCollector
  userDataPath: string
  isPackaged: boolean
  servedOrcaProfileId: string | undefined
  desktopHost: RuntimeDesktopHostPorts
  awaitLocalPtyProviderStartup?: () => Promise<void>
  registerCleanup: (cleanup: () => void) => void
}

export function initializeMainProcessRuntime(
  core: DesktopCore,
  deps: DesktopRuntimeServiceDeps
): OrcaRuntimeService {
  const { store, stats } = deps
  // Desktop and headless serve alike: whichever runs the profile's cleanup reports through here.
  installLegacyJournalRetirementReporting()
  // Process-scope subscription covers desktop, headless serve and fleet status.
  const { runtime, observedPaneIdentities } = createSharedOrcaRuntime({
    store,
    stats,
    agentSessionClaimSigner: loadAgentSessionClaimSigner(
      getProfileUserDataPath(),
      getProfileUserDataPath()
    ),
    agentHookServer,
    attestAgentHookCompatibilityAuthority: true,
    servedOrcaProfileId: deps.servedOrcaProfileId,
    skillTransactionRecovery: core.skillTransactionRecovery,
    // Paired/local settings writes must reconcile the scanner child through the same path.
    applySessionSearchSettings: applySessionSearchSettingsChange,
    desktopHost: deps.desktopHost,
    ptyHost: {
      onPtyStopped: clearProviderPtyState,
      canRecoverPersistentLocalPtys,
      areFreshLocalPtysPersistent: () => daemonOwnsFreshPersistentPtys(),
      ...(deps.awaitLocalPtyProviderStartup
        ? { awaitLocalPtyProviderStartup: deps.awaitLocalPtyProviderStartup }
        : {})
    }
  })
  // Both desktop and headless serve own a host-local search service.
  const sessionSearch = installChildSessionSearchService({
    dataRoot: getCanonicalUserDataPath(),
    getSettings: () => store.getSettings(),
    // Read the host catalog per search so added repos/renamed workspaces are immediately in scope.
    getScopeCatalog: () => sessionSearchScopeCatalogFromStore(store, LOCAL_EXECUTION_HOST_ID)
  })
  deps.registerCleanup(() => sessionSearch?.dispose())
  // Desktop and headless hosts each evaluate their own panes' rules.
  startAgentStateRulesLiveUpdates(store, (rules) =>
    recordDurableCrashBreadcrumb('agent_state_rules_active', rules)
  )
  // Each host titles its own workspaces' untitled GitHub issue links once, when they are linked.
  const disposeIssueLinkTitleFill = wireGitHubIssueLinkTitleFill(store, runtime)
  deps.registerCleanup(disposeIssueLinkTitleFill)
  bindTerminalPaneStatusLifecycle(runtime, store)
  core.runtime = runtime
  // Wire the single ownership reader at runtime creation so desktop, serve, and no-profile paths never run unwired (N1).
  setWindowOwnershipReader(runtime.windowOwnership)
  deps.registerCleanup(() => setWindowOwnershipReader(null))
  runtime.attachAgentStatusStore(agentHookServer)
  agentHookServer.subscribeEnrichedStatus((enriched) =>
    recordObservedAgentStatusPaneIdentity(observedPaneIdentities, enriched, runtime)
  )
  deps.registerCleanup(
    bindSharedRuntimeAgentHooks(runtime, agentHookServer, observedPaneIdentities)
  )
  deps.registerCleanup(() => runtime.remoteServerLayouts.dispose())

  attachSharedRuntimeHostPorts(runtime, {
    desktopHost: deps.desktopHost
  })
  runtime.startupWorkerAuthority.begin()
  return runtime
}

export function configureRuntimeServices(
  runtime: OrcaRuntimeService,
  {
    store,
    userDataPath,
    isPackaged
  }: Pick<DesktopRuntimeServiceDeps, 'store' | 'userDataPath' | 'isPackaged'>
): void {
  configureSharedCloudServices(runtime, {
    userDataPath,
    isPackaged,
    getSettings: () => store.getSettings()
  })
  runtime.setCommitMessageAgentEnvironmentResolvers({
    resolveBaseEnvironment: async () => {
      const { resolveHostAgentBaseEnvironment } =
        await import('../../runtime/agent-session/environment/structured-agent-shell-environment')
      return resolveHostAgentBaseEnvironment(store.getSettings())
    }
  })
}
