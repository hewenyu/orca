import type {
  OrcadManagedRestartResult,
  OrcadManagedStaleLockReclaimRequest,
  OrcadManagedStaleLockReclaimResult
} from '../../../../shared/remote-runtime/orcad-lifecycle/orcad-managed-runtime'
import type { ManagedServerActions } from '../../../runtime/hosts/management/managed-server-actions-registry'
import type { RemovedServerStore } from '../catalog/runtime-environment-removal-cleanup'

export type ManagedOrcadActionOptions = {
  getUserDataPath: () => string
  getActiveEnvironmentId: () => string | null | undefined
  invalidateTransport: (environmentId: string) => Promise<void> | void
  clearHostServerNotes: (sshTargetId: string, environmentId: string) => void
  clearHostServerStatus: (sshTargetId: string) => void
  store: RemovedServerStore
}

const DISABLED = (): never => {
  throw new Error('Managed remote servers are disabled.')
}

export function createManagedOrcadActions(
  _options: ManagedOrcadActionOptions
): ManagedServerActions {
  return {
    status: DISABLED,
    update: DISABLED,
    rollback: DISABLED,
    recover: DISABLED,
    stop: DISABLED,
    cancelStop: DISABLED,
    forget: DISABLED,
    forgetRedundant: DISABLED
  }
}

export async function restartManagedOrcad(
  _options: ManagedOrcadActionOptions,
  _selector: string
): Promise<OrcadManagedRestartResult> {
  return DISABLED()
}

export async function reclaimManagedOrcadStaleLock(
  _options: ManagedOrcadActionOptions,
  _selector: string,
  _request?: OrcadManagedStaleLockReclaimRequest
): Promise<OrcadManagedStaleLockReclaimResult> {
  return DISABLED()
}
