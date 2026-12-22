import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { LazyBackgroundService } from './LazyBackgroundService'
import { AiVaultTabTitleSyncGate } from '../lib/agent-session/history/title-sync/AiVaultTabTitleSyncGate'
import { TerminalSessionNameSyncGate } from '../lib/agent-session/history/session-names/TerminalSessionNameSyncGate'
import { SavedHostScopeWidenGate } from '../components/sidebar/worktree-list/listing/SavedHostScopeWidenGate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ActiveWorkspaceSyncGate } from './ActiveWorkspaceSyncGate'
import { isPairedWebClientWindow } from './chrome/desktop-window-chrome'

const DashboardPopoutBridge = lazy(
  () => import('../components/dashboard/popout-bridge/DashboardPopoutBridge')
)
// Session readiness never reverts, so mounting at ready matches the old enabled flag.
const WorkspacePortScanner = lazy(() =>
  import('../components/ports/WorkspacePortScanner').then((module) => ({
    default: module.WorkspacePortScanner
  }))
)
// Linux and Windows never load the macOS permission prompts.
const MacosTccPromptNoticeHost = lazy(() =>
  import('../hooks/MacosTccPromptNoticeHost').then((module) => ({
    default: module.MacosTccPromptNoticeHost
  }))
)
const AgentHibernationGate = lazy(() =>
  import('../lib/agent-session/hibernation/AgentHibernationGate').then((module) => ({
    default: module.AgentHibernationGate
  }))
)
// Headless native-chat projections reconcile from store state on mount, so they need not ship in the boot graph.
const NativeChatVisualGuestThemePublisher = lazy(() =>
  import('../components/native-chat/media/visuals/NativeChatVisualGuestThemePublisher').then(
    (module) => ({ default: module.NativeChatVisualGuestThemePublisher })
  )
)
const StructuredAgentSessionStatusBridge = lazy(() =>
  import('../components/native-chat/session/status/StructuredAgentSessionStatusBridge').then(
    (module) => ({ default: module.StructuredAgentSessionStatusBridge })
  )
)
const StructuredAgentSessionAttentionBridge = lazy(() =>
  import('../components/native-chat/session/attention/StructuredAgentSessionAttentionBridge').then(
    (module) => ({ default: module.StructuredAgentSessionAttentionBridge })
  )
)
/** Isolate high-churn subscriptions from App rendering; services outlive their consuming surfaces. */
export function AppBackgroundServices(): React.JSX.Element {
  const workspaceSessionReady = useAppStoreKey('workspaceSessionReady')
  const dashboardPopoutEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.experimentalAgentDashboardPopout === true
  )
  const desktop = !isPairedWebClientWindow()
  const agentHibernationEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.experimentalAgentHibernation === true
  )

  return (
    <>
      <LazyBackgroundService boundaryId="app.background.native-chat-visual-guest-theme">
        <NativeChatVisualGuestThemePublisher />
      </LazyBackgroundService>
      {workspaceSessionReady ? (
        <LazyBackgroundService boundaryId="app.background.workspace-port-scanner">
          <WorkspacePortScanner />
        </LazyBackgroundService>
      ) : null}
      <ActiveWorkspaceSyncGate />
      {desktop && window.api?.platform?.get().platform === 'darwin' ? (
        <LazyBackgroundService boundaryId="app.background.macos-tcc-prompt-notice">
          <MacosTccPromptNoticeHost />
        </LazyBackgroundService>
      ) : null}
      {/* Keep agent-status retention subscriptions out of the App render tree. */}
      <AiVaultTabTitleSyncGate />
      <TerminalSessionNameSyncGate />
      <SavedHostScopeWidenGate />
      {dashboardPopoutEnabled ? (
        <LazyBackgroundService boundaryId="app.background.dashboard-popout-bridge">
          <DashboardPopoutBridge />
        </LazyBackgroundService>
      ) : null}
      {agentHibernationEnabled ? (
        <LazyBackgroundService boundaryId="app.background.agent-hibernation-gate">
          <AgentHibernationGate />
        </LazyBackgroundService>
      ) : null}
      <LazyBackgroundService boundaryId="app.background.structured-session-status">
        <StructuredAgentSessionStatusBridge />
      </LazyBackgroundService>
      {/* Background chats have no mounted pane but still need completion attention. */}
      <LazyBackgroundService boundaryId="app.background.structured-session-attention">
        <StructuredAgentSessionAttentionBridge />
      </LazyBackgroundService>
    </>
  )
}
