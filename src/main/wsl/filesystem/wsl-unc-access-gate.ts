import {
  wslDistroStoppedMessage,
  wslDistroUnverifiableMessage
} from '../../../shared/remote-runtime/wsl-hosts/wsl-distro-not-running-refusal'
import {
  assertWslBridgePathOnline,
  WslBridgeOfflineError
} from '../host-lifecycle/wsl-bridge-offline'

export { assertWslBridgePathOnline, WslBridgeOfflineError }

export const WSL_UNC_RUNNING_LEASE_MS = 15_000

export type BlockedWslDistro =
  | { distro: string; state: 'stopped' | 'unverifiable' }
  | { distro: string; state: 'offline'; drive?: boolean; driveProject?: boolean }

export class WslDistroStoppedError extends Error {
  readonly code = 'WSL_DISTRO_STOPPED'

  constructor(
    readonly distro: string,
    options: { retryStartsIt?: boolean } = {}
  ) {
    super(wslDistroStoppedMessage(distro, options.retryStartsIt))
    this.name = 'WslDistroStoppedError'
  }
}

export class WslDistroUnverifiableError extends Error {
  readonly code = 'WSL_DISTRO_UNVERIFIABLE'

  constructor(readonly distro: string) {
    super(wslDistroUnverifiableMessage(distro))
    this.name = 'WslDistroUnverifiableError'
  }
}

export function runAsWslUserAct<T>(
  _distro: string | null | readonly (string | null)[],
  act: () => Promise<T>
): Promise<T> {
  return act()
}

export function wslDistroForPath(_path: string, _wslDistro?: string | null): string | null {
  return null
}

export function wslDistrosForPath(_path: string, _wslDistro?: string | null): string[] {
  return []
}

export function wslGitRuntimeDistro(_path: string): string | null {
  return null
}

export function wslGitDistroForPath(_path: string): string | null {
  return null
}

export function blockedWslDistroForPath(
  _path: string,
  _wslDistro?: string | null,
  _options?: { leaseMs?: number; fresh?: boolean }
): Promise<BlockedWslDistro | null> {
  return Promise.resolve(null)
}

export function blockedWslGitForPath(
  _path: string,
  _options?: { leaseMs?: number; fresh?: boolean }
): Promise<BlockedWslDistro | null> {
  return Promise.resolve(null)
}

export function guardWslUncPathAccess<T>(
  _path: string,
  access: () => Promise<T>,
  _options?: { wake?: boolean; wslDistro?: string | null }
): Promise<T> {
  return access()
}

export function noteWslDistroWokenForPath(
  _path: string,
  _wslDistro: string | null | undefined,
  _actStartedAt: number
): void {}

export function wslStopTripwireForPath(_path: string, _wslDistro?: string | null): () => void {
  return () => {}
}

export function assertWslUncPathRunning(
  _path: string,
  _wslDistro?: string | null,
  _options?: { fresh?: boolean }
): Promise<void> {
  return Promise.resolve()
}

export function wslBlockedDistroError(blocked: BlockedWslDistro): Error {
  if (blocked.state === 'offline') {
    return new WslBridgeOfflineError(blocked.distro, blocked.drive, blocked.driveProject)
  }
  return blocked.state === 'stopped'
    ? new WslDistroStoppedError(blocked.distro)
    : new WslDistroUnverifiableError(blocked.distro)
}
