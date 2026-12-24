import type { ManagedHostAgentHookStatus } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'

export async function readManagedHostAgentHookStatuses(
  _getUserDataPath: () => string
): Promise<ManagedHostAgentHookStatus[]> {
  return []
}
