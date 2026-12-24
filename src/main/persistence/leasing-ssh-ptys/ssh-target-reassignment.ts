import type { PersistedState } from '../../../shared/orca-profiles/persisted-state-types'
import type { ProtectedSecretPersistence } from '../../credentials/protected-secret-persistence'

export type SshTargetReassignmentOperations = {
  state: PersistedState
  protectedSecrets: Pick<ProtectedSecretPersistence, 'removeRetainedBlob'>
  syncProjectHostSetupCompatibilityState: () => void
  scheduleSave: () => void
}

export function reassignSshTargetId(
  _operations: SshTargetReassignmentOperations,
  _oldTargetId: string,
  _newTargetId: string
): string[] {
  return []
}
