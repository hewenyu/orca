import type { RestoredMailRedrive } from './orchestration/mailbox/notifications/restored-mail-redrive'
import { restoredMailNeedsRunningAgent } from './orchestration/mailbox/structured-pointer/restored-mail-admission'
import type { RuntimeStore } from './construction/runtime-store-contract'
import type { AdmittedMessage } from '../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import { isStructuredAttentionMuted } from './agent-session/lifecycle/structured-agent-session-mobile-attention'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../shared/execution-host/execution-host'
import type { BotWorkspacePlace } from '../../shared/bots/bot-spawned-agent-mute'
import { OrcaRuntimeWithBots } from './orca-runtime-bots'

export abstract class OrcaRuntimeWithBotSessionHost extends OrcaRuntimeWithBots {
  protected abstract readonly restoredMailRedrive: RestoredMailRedrive

  redriveVerifiedGroupMail(sessionId: string, handles: ReadonlySet<string>): void {
    const restored: string[] = []
    const delivery = this.orchestrationStructuredMailboxPointerDelivery
    for (const handle of handles) {
      if (restoredMailNeedsRunningAgent(handle) && !delivery.handingOver(handle)) {
        restored.push(handle)
      } else if (this.resolveStructuredMailboxTarget(handle)?.sessionId === sessionId) {
        void delivery.deliverRestoredForHandle(handle)
      }
    }
    if (restored.length) {
      this.restoredMailRedrive.start(restored)
    }
  }

  protected assertStructuredQueuedMessageAllowed(_sessionId: string, _messageId: string): void {}

  botLinkedSkillsFolderOfHome(_workspaceId: string | null | undefined): string | null {
    return null
  }

  protected botStructuredSessionHostDeps(_store: () => RuntimeStore) {
    return {
      owedItemAttachmentUploads: async () => new Set<string>(),
      assertQueuedMessageAllowed: (sessionId: string, messageId: string) =>
        this.assertStructuredQueuedMessageAllowed(sessionId, messageId),
      onMessageAdmitted: (message: AdmittedMessage) => this.onChatMessageAdmitted(message),
      onPermissionPicked: () => {},
      teammateListsChat: (sessionId: string, workspaceId: string) =>
        this.teammateListsChat(sessionId, workspaceId),
      sessionMembershipCurrent: () => true
    }
  }

  abstract onChatMessageAdmitted(message: AdmittedMessage): void

  abstract isWorkspaceNotificationMuted(workspaceId: string): boolean

  readBotWorkspacePlace(
    _workspaceId: string,
    _executionHostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID
  ): BotWorkspacePlace {
    return null
  }

  protected botAttentionDeliveryDeps() {
    const isWorkspaceMuted = (id: string) => this.isWorkspaceNotificationMuted(id)
    type Muted = Parameters<typeof isStructuredAttentionMuted>
    return {
      isMuted: (scope: Muted[1], news: Muted[2]) =>
        isStructuredAttentionMuted({ isWorkspaceMuted, bots: () => [] }, scope, news),
      readBotWorkspacePlace: (scope: Muted[1]) =>
        this.readBotWorkspacePlace(scope.workspaceId, scope.executionHostId),
      readBotGroupRoom: () => null,
      isBotHome: () => false,
      isOwnerSession: () => true,
      repliesInSlack: () => false
    }
  }
}
