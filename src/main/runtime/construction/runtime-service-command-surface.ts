import type { RuntimeAgentEnvironment } from '../agent-session/environment/runtime-agent-environment'
import type { RuntimeAiVaultCommands } from '../integrations/ai-vault/runtime-ai-vault-commands'
import type { RuntimeBrowserDriverController } from '../browser/driver/runtime-browser-driver-controller'
import type { RuntimeClientEventBus } from '../client/events/runtime-client-event-bus'
import type { RuntimeMessageWaiters } from '../orchestration/mailbox/runtime-message-waiters'
import type { RuntimeMobileDictationController } from '../speech/runtime-mobile-dictation-controller'
import type { RuntimeMobileNotificationController } from '../push/notifications/runtime-mobile-notification-controller'
import type { RuntimeMobileSpeechCatalog } from '../speech/runtime-mobile-speech-catalog'
import type { LazyMobileSpeechOwners } from '../speech/lazy-mobile-speech-owners'
import type { RuntimeNativeChatDraftResolutions } from '../agent-session/launch/runtime-native-chat-draft-resolutions'
import type { RuntimeSessionSearchSettingsController } from '../integrations/ai-vault/runtime-session-search-settings'
import type { RuntimeSubscriptionRegistry } from '../client/runtime-subscription-registry'
import type { NotificationAttentionAcknowledgement } from '../../../shared/notifications/notification-settings-types'
import { ownsHostReadMarks } from '../../bots/team-share/teammate-rules'
import type { RpcCallerScope } from '../rpc/callers/rpc-caller-scope'
import type { StructuredAttentionState } from '../../../shared/agent-session/view/agent-session-attention'
import { notifyRuntimeListeners } from '../events/runtime-listener-delivery'

export type RuntimeServiceCommandSurface = {
  listAiVaultSessions: RuntimeAiVaultCommands['list']
  resolveAiVaultSessionTitles: RuntimeAiVaultCommands['resolveTitles']
  prepareAiVaultSessionResume: RuntimeAiVaultCommands['prepare']
  deleteAiVaultSession: RuntimeAiVaultCommands['delete']
  setSessionSearchEnabled: RuntimeSessionSearchSettingsController['setEnabled']
  onClientEvent: RuntimeClientEventBus['on']
  notifyNativeChatLaunchDraftResolved: RuntimeNativeChatDraftResolutions['notify']
  registerSubscriptionCleanup: RuntimeSubscriptionRegistry['register']
  registerOwnedSubscriptionCleanup: RuntimeSubscriptionRegistry['registerOwned']
  cleanupSubscription: RuntimeSubscriptionRegistry['cleanup']
  retrySubscriptionCleanupAfter: RuntimeSubscriptionRegistry['retryAfter']
  cleanupSubscriptionAndWait: RuntimeSubscriptionRegistry['cleanupAndWait']
  cleanupSubscriptionsByPrefix: RuntimeSubscriptionRegistry['cleanupByPrefix']
  cleanupSubscriptionsForConnection: RuntimeSubscriptionRegistry['cleanupForConnection']
  cleanupSubscriptionIfOwnedByConnection: RuntimeSubscriptionRegistry['cleanupIfOwnedByConnection']
  getSubscriptionRegistrationVersion: RuntimeSubscriptionRegistry['getRegistrationVersion']
  releaseSubscriptionByRequest: RuntimeSubscriptionRegistry['releaseByRequest']
  onNotificationDispatched: RuntimeMobileNotificationController['onDispatched']
  getMobileNotificationListenerCount: RuntimeMobileNotificationController['getListenerCount']
  dispatchMobileNotification: RuntimeMobileNotificationController['dispatch']
  reportDesktopClientPresence: RuntimeMobileNotificationController['reportDesktopClientPresence']
  getMissedNotificationsSince: RuntimeMobileNotificationController['getMissedSince']
  configureNotificationDismissalStore: RuntimeMobileNotificationController['configureDismissalStore']
  closeNotificationDismissals: RuntimeMobileNotificationController['closeDismissals']
  reconcileDismissedPushes: RuntimeMobileNotificationController['reconcileDismissedPushes']
  getMobileNotificationEpoch: RuntimeMobileNotificationController['getEpoch']
  dismissMobileNotification: RuntimeMobileNotificationController['dismiss']
  retireNotificationAttention: RuntimeMobileNotificationController['acknowledgeAttention']
  /** A teammate's read leaves the owner's attention (rule 6). */
  acknowledgeNotificationAttention(
    acknowledgement: NotificationAttentionAcknowledgement,
    reader: RpcCallerScope | undefined
  ): void
  reconcileStructuredPromptAttention: RuntimeMobileNotificationController['reconcileStructuredPromptAttention']
  /** Hears each prompt settlement: the local host's pending prompts, or a remote session's settle. */
  onStructuredPromptsSettled(listener: (state: StructuredAttentionState) => void): () => void
  dispatchPluginNotification: RuntimeMobileNotificationController['dispatchPlugin']
  dispatchOwnerNotice: RuntimeMobileNotificationController['dispatchOwnerNotice']
  setMobilePushRegistrar: RuntimeMobileNotificationController['setPushRegistrar']
  testMobilePushDevice: RuntimeMobileNotificationController['testPushDevice']
  registerMobilePushDevice: RuntimeMobileNotificationController['registerPushDevice']
  unregisterMobilePushDevice: RuntimeMobileNotificationController['unregisterPushDevice']
  coveredMobilePushTokenDigests: RuntimeMobileNotificationController['coveredPushTokenDigests']
  setCommitMessageAgentEnvironmentResolvers: RuntimeAgentEnvironment['setCommitMessageAgentEnvironment']
  getCommitMessageAgentEnvironmentResolvers: RuntimeAgentEnvironment['getCommitMessageAgentEnvironment']
  listMobileSpeechModels: RuntimeMobileSpeechCatalog['list']
  downloadMobileSpeechModel: RuntimeMobileSpeechCatalog['download']
  deleteMobileSpeechModel: RuntimeMobileSpeechCatalog['delete']
  configureMobileDictation: RuntimeMobileSpeechCatalog['configure']
  startMobileDictation: RuntimeMobileDictationController['start']
  feedMobileDictation: RuntimeMobileDictationController['feed']
  finishMobileDictation: RuntimeMobileDictationController['finish']
  cancelMobileDictation: RuntimeMobileDictationController['cancel']
  getAllBrowserDrivers: RuntimeBrowserDriverController['getAll']
  reclaimBrowserForDesktop: RuntimeBrowserDriverController['reclaimForDesktop']
  notifyMessageArrived(handle: string, messageType?: string, escalationId?: string): void
  waitForMessage: RuntimeMessageWaiters['wait']
  notifyMessageWaiters: RuntimeMessageWaiters['notify']
  cancelMessageWaiters: RuntimeMessageWaiters['cancel']
}

type RuntimeServiceCommandOwners = {
  aiVault: Pick<RuntimeAiVaultCommands, keyof RuntimeAiVaultCommands>
  sessionSearchSettings: RuntimeSessionSearchSettingsController
  clientEvents: RuntimeClientEventBus
  nativeChatDraftResolutions: RuntimeNativeChatDraftResolutions
  subscriptions: RuntimeSubscriptionRegistry
  mobileNotifications: RuntimeMobileNotificationController
  agentEnvironment: RuntimeAgentEnvironment
  mobileSpeechOwners: LazyMobileSpeechOwners
  browserDrivers: RuntimeBrowserDriverController
  messageWaiters: RuntimeMessageWaiters
}

export function installRuntimeServiceCommandSurface(
  target: RuntimeServiceCommandSurface,
  owners: RuntimeServiceCommandOwners
): void {
  const vault = owners.aiVault
  const sessionSearchSettings = owners.sessionSearchSettings
  const events = owners.clientEvents
  const drafts = owners.nativeChatDraftResolutions
  const subscriptions = owners.subscriptions
  const notifications = owners.mobileNotifications
  const agentEnvironment = owners.agentEnvironment
  const speechOwners = owners.mobileSpeechOwners
  const browsers = owners.browserDrivers
  const waiters = owners.messageWaiters
  const promptSettlementListeners = new Set<(state: StructuredAttentionState) => void>()
  Object.assign(target, {
    listAiVaultSessions: vault.list.bind(vault),
    resolveAiVaultSessionTitles: vault.resolveTitles.bind(vault),
    prepareAiVaultSessionResume: vault.prepare.bind(vault),
    deleteAiVaultSession: vault.delete.bind(vault),
    setSessionSearchEnabled: sessionSearchSettings.setEnabled.bind(sessionSearchSettings),
    onClientEvent: events.on.bind(events),
    notifyNativeChatLaunchDraftResolved: drafts.notify.bind(drafts),
    registerSubscriptionCleanup: subscriptions.register.bind(subscriptions),
    registerOwnedSubscriptionCleanup: subscriptions.registerOwned.bind(subscriptions),
    cleanupSubscription: subscriptions.cleanup.bind(subscriptions),
    retrySubscriptionCleanupAfter: subscriptions.retryAfter.bind(subscriptions),
    cleanupSubscriptionAndWait: subscriptions.cleanupAndWait.bind(subscriptions),
    cleanupSubscriptionsByPrefix: subscriptions.cleanupByPrefix.bind(subscriptions),
    cleanupSubscriptionsForConnection: subscriptions.cleanupForConnection.bind(subscriptions),
    cleanupSubscriptionIfOwnedByConnection:
      subscriptions.cleanupIfOwnedByConnection.bind(subscriptions),
    getSubscriptionRegistrationVersion: subscriptions.getRegistrationVersion.bind(subscriptions),
    releaseSubscriptionByRequest: subscriptions.releaseByRequest.bind(subscriptions),
    onNotificationDispatched: notifications.onDispatched.bind(notifications),
    getMobileNotificationListenerCount: notifications.getListenerCount.bind(notifications),
    dispatchMobileNotification: notifications.dispatch.bind(notifications),
    reportDesktopClientPresence: notifications.reportDesktopClientPresence.bind(notifications),
    getMissedNotificationsSince: notifications.getMissedSince.bind(notifications),
    configureNotificationDismissalStore: notifications.configureDismissalStore.bind(notifications),
    closeNotificationDismissals: notifications.closeDismissals.bind(notifications),
    reconcileDismissedPushes: notifications.reconcileDismissedPushes.bind(notifications),
    getMobileNotificationEpoch: notifications.getEpoch.bind(notifications),
    dismissMobileNotification: notifications.dismiss.bind(notifications),
    retireNotificationAttention: notifications.acknowledgeAttention.bind(notifications),
    acknowledgeNotificationAttention: (
      acknowledgement: NotificationAttentionAcknowledgement,
      reader: RpcCallerScope | undefined
    ) => {
      if (!ownsHostReadMarks(reader)) {
        return
      }
      notifications.acknowledgeAttention(acknowledgement)
      events.emit({ type: 'notificationAttentionAcknowledged', acknowledgement })
    },
    reconcileStructuredPromptAttention: (state: StructuredAttentionState) => {
      notifications.reconcileStructuredPromptAttention(state)
      notifyRuntimeListeners(
        promptSettlementListeners,
        (listener) => listener(state),
        'structured prompt settlement'
      )
    },
    onStructuredPromptsSettled: (listener: (state: StructuredAttentionState) => void) => {
      promptSettlementListeners.add(listener)
      return () => promptSettlementListeners.delete(listener)
    },
    dispatchPluginNotification: notifications.dispatchPlugin.bind(notifications),
    dispatchOwnerNotice: notifications.dispatchOwnerNotice.bind(notifications),
    setMobilePushRegistrar: notifications.setPushRegistrar.bind(notifications),
    testMobilePushDevice: notifications.testPushDevice.bind(notifications),
    registerMobilePushDevice: notifications.registerPushDevice.bind(notifications),
    unregisterMobilePushDevice: notifications.unregisterPushDevice.bind(notifications),
    coveredMobilePushTokenDigests: notifications.coveredPushTokenDigests.bind(notifications),
    setCommitMessageAgentEnvironmentResolvers:
      agentEnvironment.setCommitMessageAgentEnvironment.bind(agentEnvironment),
    getCommitMessageAgentEnvironmentResolvers:
      agentEnvironment.getCommitMessageAgentEnvironment.bind(agentEnvironment),
    listMobileSpeechModels: (params) =>
      speechOwners.loadMobileSpeech().then((speech) => speech.list(params)),
    downloadMobileSpeechModel: (modelId) =>
      speechOwners.loadMobileSpeech().then((speech) => speech.download(modelId)),
    deleteMobileSpeechModel: (modelId, locale) =>
      speechOwners.loadMobileSpeech().then((speech) => speech.delete(modelId, locale)),
    configureMobileDictation: (params) =>
      speechOwners.loadMobileSpeech().then((speech) => speech.configure(params)),
    startMobileDictation: (params) =>
      speechOwners.loadMobileDictation().then((dictation) => dictation.start(params)),
    feedMobileDictation: (params) => {
      const dictation = speechOwners.getLoadedMobileDictation()
      if (!dictation) {
        throw new Error('dictation_stream_not_started')
      }
      return dictation.feed(params)
    },
    finishMobileDictation: (params) =>
      speechOwners
        .loadMobileDictation()
        .then((dictation) =>
          dictation.finish(params, agentEnvironment.getCommitMessageAgentEnvironment())
        ),
    cancelMobileDictation: (params) =>
      speechOwners.loadMobileDictation().then((dictation) => dictation.cancel(params)),
    getAllBrowserDrivers: browsers.getAll.bind(browsers),
    reclaimBrowserForDesktop: browsers.reclaimForDesktop.bind(browsers),
    waitForMessage: waiters.wait.bind(waiters),
    notifyMessageWaiters: waiters.notify.bind(waiters),
    cancelMessageWaiters: waiters.cancel.bind(waiters)
  })
}
