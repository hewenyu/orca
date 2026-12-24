import type { WslUncPathSubject } from '../../../shared/file-access/wsl-paths'
import {
  WSL_BRIDGE_OFFLINE_CODE,
  wslBridgeOfflineMessage
} from '../../../shared/remote-runtime/wsl-hosts/wsl-distro-not-running-refusal'

export type WslBridgeOfflineSubject = WslUncPathSubject & { driveProject?: true }

export class WslBridgeOfflineError extends Error {
  readonly code = WSL_BRIDGE_OFFLINE_CODE

  constructor(
    readonly distro: string,
    readonly drive = false,
    readonly driveProject = false
  ) {
    super(wslBridgeOfflineMessage(distro, drive, driveProject))
    this.name = 'WslBridgeOfflineError'
  }
}

export function wslBridgeOffline(): boolean {
  return false
}

export function wslBridgeOfflineSubjectOfPath(
  _path: string | null | undefined
): WslBridgeOfflineSubject | null {
  return null
}

export function wslBridgeOfflineDistroOfPath(_path: string | null | undefined): string | null {
  return null
}

export function assertWslBridgePathOnline(_path: string | null | undefined): void {}
