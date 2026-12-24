import {
  SHARED_BOTS_PHONE_ACCEPT_METHOD,
  SHARED_BOTS_PHONE_DECLINE_METHOD,
  SHARED_BOTS_PHONE_LIST_METHOD,
  SHARED_BOTS_PHONE_PROVISION_METHOD
} from '../../../../shared/bots/bot-share-phone'
import { ORCA_SIDEBAR_INPUTS_IS_MAIN } from '../../../../shared/sidebar-list/feed/sidebar-inputs-switch'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'
import { MOBILE_MANAGED_SERVER_RPC_METHODS } from './runtime-rpc-mobile-host-update-methods'

/** Phone methods the relaying Mac always answers itself, even when the call names a server. */
export const PAIRED_DESKTOP_METHODS = [
  // Device and pairing concerns of the phone's own pairing.
  'mobileWeb.bundle.brotliRange',
  'mobileWeb.bundle.chunk',
  'mobileWeb.bundle.localeCatalog',
  'mobileWeb.bundle.manifest',
  'mobileWeb.bundle.range',
  'notifications.getMissedSince',
  'notifications.registerPush',
  'notifications.subscribe',
  'notifications.testPush',
  'notifications.unregisterPush',
  'notifications.unsubscribe',
  'pairing.getEndpoints',
  'pairing.getDirectEndpoints',
  ...(PERSONAL_PHASE1_SURFACES.orcaCloudAccount ? (['pairing.provisionRelay'] as const) : []),
  'pairing.registerDeviceKey',
  'pairing.exchangeTicket',
  ...(PERSONAL_PHASE1_SURFACES.bots
    ? ([
        SHARED_BOTS_PHONE_LIST_METHOD,
        SHARED_BOTS_PHONE_PROVISION_METHOD,
        SHARED_BOTS_PHONE_ACCEPT_METHOD,
        SHARED_BOTS_PHONE_DECLINE_METHOD
      ] as const)
    : []),
  ...(PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
    ? ([
        'mobileRelay.hosts.list',
        'mobileRelay.hosts.worktrees',
        'mobileRelay.hosts.unwatchRows',
        ...MOBILE_MANAGED_SERVER_RPC_METHODS
      ] as const)
    : []),
  // The sidebar's Project grouping inputs, as the desktop window last published them.
  'mobileRelay.projectSections',
  ...(PERSONAL_PHASE1_SURFACES.voiceDictation
    ? ([
        'speech.dictation.cancel',
        'speech.dictation.chunk',
        'speech.dictation.finish',
        'speech.dictation.setup',
        'speech.dictation.start',
        'speech.models.delete',
        'speech.models.download',
        'speech.models.list'
      ] as const)
    : []),
  // The Mac also forwards it to every open server connection of that phone.
  'runtime.clientCapabilities.update',
  // The Mac republishes host changes it already observes.
  'runtime.clientEvents.subscribe',
  'runtime.clientEvents.unsubscribe',
  // Its shell has no network: the host that served the page fetches a Markdown file's remote images.
  'linkPreview.image',
  'diagnostics.memory',
  ...(PERSONAL_PHASE1_SURFACES.statsPage ? (['stats.summary'] as const) : []),
  'ui.get',
  'ui.mutateOrcaHookTrust',
  'ui.recordFeatureInteraction',
  'ui.set',
  'ui.setWorkspaceNotificationMuted',
  ...(PERSONAL_PHASE1_SURFACES.aiProviderAccounts
    ? ([
        'accounts.consumeCodexResetCredit',
        'accounts.useClaudeResetGrant',
        'accounts.hostSignInCancel',
        'accounts.hostSignInStart',
        'accounts.hostSignInSubmitCode',
        'accounts.hostSignInWait',
        'accounts.list',
        'accounts.renameClaude',
        'accounts.renameCodex',
        'accounts.selectClaude',
        'accounts.selectCodex',
        'accounts.selectCodexForTarget',
        'accounts.selectData',
        'accounts.subscribe',
        'accounts.unsubscribe'
      ] as const)
    : []),
  ...(PERSONAL_PHASE1_SURFACES.orcaCloudAccount
    ? (['artifacts.mobileAvailability', 'artifacts.mobileList'] as const)
    : []),
  'github.project.addIssueCommentBySlug',
  'github.project.clearItemField',
  'github.project.deleteIssueCommentBySlug',
  'github.project.listAccessible',
  'github.project.listAssignableUsersBySlug',
  'github.project.listIssueTypesBySlug',
  'github.project.listLabelsBySlug',
  'github.project.listViews',
  'github.project.resolveRef',
  'github.project.updateIssueBySlug',
  'github.project.updateIssueCommentBySlug',
  'github.project.updateIssueTypeBySlug',
  'github.project.updateItemField',
  'github.project.updatePullRequestBySlug',
  'github.project.viewTable',
  'github.project.workItemDetailsBySlug',
  // User preferences live on the Mac; the phone's settings screens mirror the desktop's.
  'settings.get',
  'settings.getTerminalQuickCommands',
  'settings.mutateNativeChatSessionOptions',
  'settings.update',
  'settings.updateTerminalQuickCommands',
  'terminal.getAutoRestoreFit',
  'terminal.setAutoRestoreFit',
  // The desktop's own repo icons, as small data URLs.
  'sidebarInputs.repoIcons',
  // Per-section collapse and the sidebar feed exist only with ORCA_SIDEBAR_INPUTS=main.
  ...(ORCA_SIDEBAR_INPUTS_IS_MAIN ? (['ui.setCollapsed', 'sidebarInputs.read'] as const) : [])
] as const
