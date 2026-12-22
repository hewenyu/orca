import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { WorkspaceSessionHydrationOptions } from '@/lib/workspace/persistence/workspace-session-hydration-keys'
import type { HostSessionSlices } from '@/lib/workspace/persistence/workspace-session-host-split'
import type { ProjectExecutionRuntimeResolution } from '../../../../shared/execution-host/project-execution-runtime'

export type TerminalCreationExecutionFacts = {
  hostId: ExecutionHostId
  connectionId: string | null
  platform: NodeJS.Platform
  isRemote: boolean
  isWsl: boolean
  projectRuntime?: ProjectExecutionRuntimeResolution
}

/** In-memory recovery claim consumed only after the resumed terminal hook becomes live. */
export type AutomaticAgentResumeClaim = {
  worktreeId: string
  launchAgent: TuiAgent
  providerSession: AgentProviderSessionMetadata
}

export type HydrateWorkspaceSessionOptions = {
  runtimeHostIdByWorkspaceSessionKey?: Record<string, ExecutionHostId>
  /** Rows parked for hosts that lost a contested workspace id; omitted leaves the store's copy. */
  contestedHostWorkspaceSessions?: HostSessionSlices
  /** Partition each restored session key was read from; omitted leaves the store's copy. */
  contestedPrimaryHostBySessionKey?: Record<string, ExecutionHostId>
  /** Runtime partitions the cold read loaded; omitted leaves the store's copy. */
  hydratedRuntimeSessionHostIds?: ExecutionHostId[]
} & WorkspaceSessionHydrationOptions
