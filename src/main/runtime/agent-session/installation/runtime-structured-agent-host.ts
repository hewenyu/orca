import type { AgentTransitionDetector } from '../../../agent-hooks/observations/agent-transition-detector'
import type { TeammateHomeBots } from '../records/agent-session-record-home-names'
import type { AgentSessionRecordStoreLocation } from '../records/agent-session-record-store-slot'
import {
  localAgentSessionRecordStoreLocation,
  startLocalAgentSessionRecordStoreOpen,
  type AgentSessionRecordStoreStartupOpen
} from '../records/local-agent-session-record-store-startup-open'
import { ensureStructuredAgentModelCatalogOwner } from '../model-catalog/structured-agent-model-catalog-wiring'
import type { StructuredAgentModelCatalogDeps } from './structured-agent-runtime-registration-types'
import { nativeChatShellEnvironmentPolicy } from '../../../../shared/native-chat/settings/native-chat-shell-environment'
import { resolveStructuredAgentCommandAsync } from '../../../native-chat/agent-launch/structured-agent-command-resolution'
import { structuredAgentConfiguredArgs } from '../../../native-chat/agent-launch/structured-agent-configured-args'
import { getProfileUserDataPath } from '../../../orca-profiles/profile-storage-paths'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  structuredAgentLaunchEnv,
  type StructuredAgentLaunchEnvSettings
} from '../environment/structured-agent-launch-env'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { RuntimeWorkspaceCatalog } from '../../workspaces/catalog/workspace-catalog'
import type { OrcaRuntimeWithRefreshPtyWorktreeRecordsFromController } from '../../terminal/lifecycle/pty-worktree-refresh'
import type { RuntimeAgentEnvironment } from '../environment/runtime-agent-environment'
import type { OrcaRuntimeWithPruneMobileSessionTabGroupLayout } from '../../session-lifecycle/projection/prune-mobile-session-tab-group-layout'
import type { OrcaRuntimeWithGetStructuredAgentSessionCreateSupport } from '../../session-tabs/chat/structured-session-create-support'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { OrcaRuntimeWithStartTuiIdleVisibleReadProbe } from '../../terminal/wait/terminal-wait-visible-probe'

type TabGroupLayout = OrcaRuntimeWithPruneMobileSessionTabGroupLayout
type CreateSupport = OrcaRuntimeWithGetStructuredAgentSessionCreateSupport

export abstract class RuntimeStructuredAgentHost extends OrcaRuntimeWithStartTuiIdleVisibleReadProbe {
  abstract readonly agentTransitions: Pick<AgentTransitionDetector, 'subscribe' | 'phaseOf'>
  /** The bots every record-store open of this runtime titles teammates' Homes by. */
  protected readonly teammateHomeBots: TeammateHomeBots = () => this.store?.getBots?.() ?? []

  /** The local record store as every opener of this runtime opens it. */
  protected recordStoreLocation(): AgentSessionRecordStoreLocation {
    return localAgentSessionRecordStoreLocation(
      this.legacyStructuredSessionTabIds,
      this.teammateHomeBots
    )
  }

  /** Starts the saved-chat open early; the next startup restoration consumes this attempt. */
  beginStructuredAgentSessionStartupOpen(
    maintenanceAfter: Promise<void>,
    open?: AgentSessionRecordStoreStartupOpen
  ): void {
    this.structuredAgentSessionStartupOpen =
      open ?? startLocalAgentSessionRecordStoreOpen(this.recordStoreLocation(), maintenanceAfter)
  }

  /** Apply the host-owning desktop's account overlay to configured agent environment. */
  protected structuredAgentLaunchEnv(
    agent: StructuredAgentId,
    settings: Partial<StructuredAgentLaunchEnvSettings>
  ) {
    return structuredAgentLaunchEnv(agent, settings, {})
  }

  protected structuredAgentCatalogDependencies(): StructuredAgentModelCatalogDeps {
    return {
      stateDirectory: getProfileUserDataPath(),
      // Resolve plain folder workspaces as well as git worktrees (using TaskFolder root for multi-repo workspaces).
      resolveWorkspacePath: async (workspaceId) => {
        const resolved = await this.resolveRuntimeFileTarget(`id:${workspaceId}`)
        return resolved.worktree.taskFolderRoot ?? resolved.worktree.path
      },
      resolveClaudeCommand: (options) =>
        resolveStructuredAgentCommandAsync('claude', this.requireStore().getSettings(), options),
      resolveCodexCommand: (options) =>
        resolveStructuredAgentCommandAsync('codex', this.requireStore().getSettings(), options),
      resolveLaunchArgs: (agent) =>
        structuredAgentConfiguredArgs(agent, this.requireStore().getSettings()),
      resolveShellEnvironmentPolicy: () =>
        nativeChatShellEnvironmentPolicy(this.requireStore().getSettings()),
      resolveClaudeAuthPolicy: () => ({ account: 'system' }),
      resolveAgentLaunchEnv: (agent) =>
        isTuiAgent(agent)
          ? this.structuredAgentLaunchEnv(agent, this.requireStore().getSettings())
          : {},
      resolveAgentCommandSettings: () => this.requireStore().getSettings(),
      resolveAgentAccountHome: (agent) => this.resolveStructuredAgentAccountHome(agent, 'catalog'),
      ...(this.prepareCodexCatalogProbeHomeFn
        ? { prepareCodexCatalogProbeHome: this.prepareCodexCatalogProbeHomeFn }
        : {})
    }
  }

  async structuredAgentModelCatalog() {
    return (await ensureStructuredAgentModelCatalogOwner(this.structuredAgentCatalogDependencies()))
      .modelCatalog
  }

  protected abstract listResolvedWorktreeSnapshot(
    ...args: Parameters<RuntimeWorkspaceCatalog['listResolvedWorktreeSnapshot']>
  ): ReturnType<RuntimeWorkspaceCatalog['listResolvedWorktreeSnapshot']>

  protected abstract refreshPtyWorktreeRecordsFromController(
    ...args: Parameters<
      OrcaRuntimeWithRefreshPtyWorktreeRecordsFromController['refreshPtyWorktreeRecordsFromController']
    >
  ): ReturnType<
    OrcaRuntimeWithRefreshPtyWorktreeRecordsFromController['refreshPtyWorktreeRecordsFromController']
  >

  protected abstract isWorktreeTerminalSleepHeld(workspaceId: string): boolean

  abstract notifyFolderWorkspaceChanged(): void

  abstract notifyBranchRenamed(repoId: string): void

  abstract notifyWorktreeFolderRenamed(
    repoId: string,
    oldWorktreeId: string,
    newWorktreeId: string
  ): void

  declare getCommitMessageAgentEnvironmentResolvers: RuntimeAgentEnvironment['getCommitMessageAgentEnvironment']
  abstract refreshStructuredConversationTabTitle(
    ...args: Parameters<TabGroupLayout['refreshStructuredConversationTabTitle']>
  ): ReturnType<TabGroupLayout['refreshStructuredConversationTabTitle']>
  abstract resolveStructuredAgentAccountHome(
    ...args: Parameters<CreateSupport['resolveStructuredAgentAccountHome']>
  ): ReturnType<CreateSupport['resolveStructuredAgentAccountHome']>
  abstract resolveStructuredAgentLaunchAccountHome(
    ...args: Parameters<CreateSupport['resolveStructuredAgentLaunchAccountHome']>
  ): ReturnType<CreateSupport['resolveStructuredAgentLaunchAccountHome']>
  abstract prepareStructuredAgentLaunchAccountHome(
    ...args: Parameters<CreateSupport['prepareStructuredAgentLaunchAccountHome']>
  ): ReturnType<CreateSupport['prepareStructuredAgentLaunchAccountHome']>
  abstract prepareSelectedCodexHomeForChat(
    ...args: Parameters<CreateSupport['prepareSelectedCodexHomeForChat']>
  ): ReturnType<CreateSupport['prepareSelectedCodexHomeForChat']>
  abstract codexSystemDefaultHomeSelected(): boolean
  protected abstract assertStructuredChatAcquireAdmissible(
    record: AgentSessionRecord
  ): Promise<void>
}
