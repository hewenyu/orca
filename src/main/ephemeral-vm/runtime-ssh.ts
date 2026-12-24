import type { EphemeralVmRecipeConnection } from '../../shared/remote-runtime/ephemeral-vm-recipes/ephemeral-vm-recipes'
import type { SshTarget } from '../../shared/remote-runtime/ssh/ssh-types'

export type RuntimeOwnedSshConnectionResult = {
  targetId: string
  target: SshTarget
  environmentId: string
}

export function refreshRuntimeOwnedSshTarget(_args: {
  runtimeId: string
  connection: Extract<EphemeralVmRecipeConnection, { type: 'ssh' }>
}): SshTarget {
  throw new Error('Remote SSH runtimes are disabled.')
}

export async function connectRuntimeOwnedSshTarget(_args: {
  runtimeId: string
  connection: Extract<EphemeralVmRecipeConnection, { type: 'ssh' }>
}): Promise<RuntimeOwnedSshConnectionResult> {
  throw new Error('Remote SSH runtimes are disabled.')
}

export async function disconnectRuntimeOwnedSshTarget(
  _targetId: string | undefined
): Promise<void> {}

export async function removeRuntimeOwnedSshTarget(_targetId: string | undefined): Promise<void> {}
