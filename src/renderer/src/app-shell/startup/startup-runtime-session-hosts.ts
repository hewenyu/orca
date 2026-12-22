import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export async function listRuntimeSessionHostsForStartup(): Promise<{
  hostIds: ExecutionHostId[]
  sshHostIdByRuntimeHostId: Map<ExecutionHostId, ExecutionHostId>
  registeredEnvironmentIds?: ReadonlySet<string>
}> {
  // Only local workspaces participate in restore. No remote host discovery during boot.
  return { hostIds: [], sshHostIdByRuntimeHostId: new Map(), registeredEnvironmentIds: new Set() }
}
