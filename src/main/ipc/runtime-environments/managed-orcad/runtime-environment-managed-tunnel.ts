import { resolveEnvironment } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import type { KnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type {
  SshManagedServerStatus,
  SshTarget
} from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { RelayedClientAudience } from '../../../../shared/remote-runtime/relay/relayed-client-audience'

export type ManagedRuntimeCallPreparation = {
  wslStart?: 'never'
  audience?: RelayedClientAudience
  recipeVmHoldMs?: number
  background?: boolean
  wake?: boolean
}

type PreparedManagedRuntimeRequest = {
  environment: KnownRuntimeEnvironment
  before: KnownRuntimeEnvironment
  wokenPairingRevision: number | null
}

export async function resolveManagedRuntimeEnvironment(
  userDataPath: string,
  selector: string,
  preparation?: ManagedRuntimeCallPreparation,
  method?: string,
  signal?: AbortSignal
): Promise<Awaited<ReturnType<typeof resolveEnvironment>>> {
  return (await prepareManagedRuntimeRequest(userDataPath, selector, preparation, method, signal))
    .environment
}

export async function prepareManagedRuntimeRequest(
  userDataPath: string,
  selector: string,
  _preparation?: ManagedRuntimeCallPreparation,
  _method?: string,
  _signal?: AbortSignal
): Promise<PreparedManagedRuntimeRequest> {
  const environment = await resolveEnvironment(userDataPath, selector)
  return { environment, before: environment, wokenPairingRevision: null }
}

export async function requireWslHostWithoutStart(
  _userDataPath: string,
  _selector: string,
  _preparation: ManagedRuntimeCallPreparation
): Promise<void> {}

export async function wakeIdleStoppedWslHost(_environmentId: string): Promise<void> {}
export function installManagedOrcadStartStatus(): void {}
export function publishResolvedChangedHostStatus(
  _target: SshTarget,
  _environmentId: string,
  _automationsLeftDisabled?: number
): void {}
export function publishHostServerStatus(_targetId: string, _status: SshManagedServerStatus): void {}
export function clearManagedServerNotes(_targetId: string, _environmentId: string): void {}
export function clearLaunchSessionNote(_targetId: string, _environmentId: string): void {}
