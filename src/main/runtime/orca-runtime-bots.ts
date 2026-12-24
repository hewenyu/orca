import type { AgentStatusOrchestrationContext } from '../../shared/agent-status/contracts/agent-status-types'
import type { Bot } from '../../shared/bot-types'
import type { BotChangeScope, BotNeedsYouCounts } from '../../shared/bots/bot-change-scope'
import type { WorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { WorkspaceLineage } from '../../shared/worktree/lineage-types'
import { LazyBotShareServices, type BotShareClientSource } from './orca-runtime-bot-shares'
import { OrcaRuntimeWithBotTeamShare } from './orca-runtime-bot-team-share'
import type { DispatchRowChange } from './orchestration/db/worker-status-notice'

export type CachedPairedBotRoster = {
  environmentId: string
  server: { id: string; name: string }
  bots: readonly { id: string; name: string }[]
}

export type BotControllerStub = {
  list: () => readonly Bot[]
  enabled: () => boolean
  get: (id: string) => Bot | undefined
  getByHome: (workspaceId: string) => Bot | undefined
  memory: {
    removed: (botId: string) => void
    historySettled: () => Promise<void>
  }
  slackIcons: {
    forget: (botId: string) => Promise<void>
    shownRecords: { finalSave: () => Promise<void> }
  }
}

export abstract class OrcaRuntimeWithBots extends OrcaRuntimeWithBotTeamShare {
  protected servedOrcaProfileId: string | null = null

  serveOrcaProfile(profileId: string): void {
    this.servedOrcaProfileId = profileId
  }

  botAccessWatch: null = null
  connectorGitHubInstallations: null = null
  telegramHost: null = null
  telegramHostLifecycle: null = null
  larkHost: null = null
  larkHostLifecycle: null = null
  imessageHost: null = null

  private readonly botWriteListeners = new Set<() => void>()
  readonly unsettledBotSessions = { forget: (_botId: string) => {} }

  override beforeEditorSave(_path: string): Promise<((saved: string) => void) | null> {
    return Promise.resolve(null)
  }

  onBotsWritten(listener: () => void): () => void {
    this.botWriteListeners.add(listener)
    return () => this.botWriteListeners.delete(listener)
  }

  readonly bots: BotControllerStub = {
    list: () => [],
    enabled: () => false,
    get: () => undefined,
    getByHome: () => undefined,
    memory: {
      removed: () => {},
      historySettled: () => Promise.resolve()
    },
    slackIcons: {
      forget: () => Promise.resolve(),
      shownRecords: { finalSave: () => Promise.resolve() }
    }
  }

  private readonly shareServices = new LazyBotShareServices({
    listAutomations: () => this.store?.listAutomations?.() ?? [],
    listRepos: () => this.listRepos()
  })

  botSharePicks() {
    return this.shareServices.picks()
  }

  setBotShareClient(client: BotShareClientSource, download: unknown): void {
    this.shareServices.setClient(client, download)
  }

  botShares() {
    return this.shareServices.service()
  }

  inAutomationLane: <T>(automationId: string, operation: () => Promise<T>) => Promise<T> = (
    _automationId,
    operation
  ) => operation()

  readonly lookAround = {
    forget: (_botId: string) => {},
    activeRunMode: (_sessionId: string): 'look-around' | 'reply-only' | null => null,
    botOfLook: (_sessionId: string) => null,
    botOfTidyUp: (_sessionId: string) => null
  }

  agentOrchestrationByPaneKey(): Record<string, AgentStatusOrchestrationContext> | undefined {
    return this.agentProjections.orchestrationReply.current()
  }

  readonly pairedBotRosters = {
    read: async (): Promise<readonly CachedPairedBotRoster[]> => [],
    peek: (): readonly CachedPairedBotRoster[] => []
  }

  readonly botItems = {
    itemWrites: { value: 0 },
    existingStore: async (_open?: boolean) => null,
    store: () => {
      throw new Error('Bot items are disabled in Sunshine.')
    },
    forgetBot: async (_botId: string) => {},
    needsYouCounts: async (_now?: number): Promise<BotNeedsYouCounts | null> => null,
    workersWritten: (_dispatchIds: readonly string[], _deleted?: boolean) => {},
    dispatchChanged: (_dispatchId: string | null) => {},
    owedCommentAttachmentUploads: async (_stateDir: string, _root: string) => new Set<string>()
  }

  protected readonly botItemDispatchHolds = {
    writeRevision: () => 0,
    readHeldDispatches: async (_dispatchIds: readonly string[]) => new Set<string>()
  }

  abstract deleteAutomation(id: string): Promise<{ removed: boolean; id: string }>
  abstract notifyMcpServersChanged(): void

  protected abstract leaveBotGroups(botId: string): Promise<void>

  abstract listWorkspaceLineage(): Promise<Record<WorkspaceKey, WorkspaceLineage>>

  notifyProjectBoundBotMcpScopesChanged(): void {}

  notifyBotsChanged = (scope: BotChangeScope = {}): void => {
    this.notifier?.botsChanged?.(scope)
    this.emitClientEvent({ type: 'botsChanged', ...scope })
  }

  notifyConnectorStatusChanged = (): void => {}
  readonly notifySharedBotsChanged = (): void => this.notifyBotsChanged({ kinds: ['bot'] })
  notifyBotAccessRequestsChanged = (): void => this.notifyBotsChanged({ kinds: ['access'] })

  notifyBotGroupsChanged(groupIds?: readonly string[]): void {
    this.notifyBotsChanged({ kinds: ['groups'], ...(groupIds ? { groupIds } : {}) })
  }

  protected botFederatedWorkersChanged(_dispatchIds: readonly string[]): void {}

  protected botDispatchChanged(_dispatchId: string | null, _change: DispatchRowChange): void {}
}
