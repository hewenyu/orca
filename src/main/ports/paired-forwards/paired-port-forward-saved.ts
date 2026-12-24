import type { SavedPortForward } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { PairedServerSavedPortForwards } from '../../../shared/remote-runtime/host-catalog/paired-server-saved-port-forwards'

export type ForwardMapping = {
  localPort: number
  remoteHost: string
  remotePort: number
}

export type PairedPortForwardStore = {
  all: () => Readonly<Record<string, unknown>>
  set: (environmentId: string, record: PairedServerSavedPortForwards | null) => void
}

export type SavedForwardChange = {
  entry?: { localPort: number; remoteHost: string; remotePort: number; label?: string }
  source?: 'manual' | 'automatic'
}

export function setPairedPortForwardStore(_store: PairedPortForwardStore | null): void {}
export function savedPairedPortForwards(_environmentId: string): SavedPortForward[] {
  return []
}
export function savedPairedPortForwardEnvironmentIds(): string[] {
  return []
}
export function savedForwardLocalPorts(_environmentId?: string): Set<number> {
  return new Set()
}
export function savePairedPortForwards(
  _environmentId: string,
  _hostKey: string,
  _remove: readonly ForwardMapping[],
  _add?: SavedForwardChange
): void {}
export function forgetSavedPairedPortForwards(_environmentId: string): void {}
export function recordRestoredPortForwardMove(
  _environmentId: string,
  _from: number,
  _to: number
): void {}
export function restoredPairedPortForwardMovesPending(): boolean {
  return false
}
export function takeRestoredPairedPortForwardMoves(_environmentId?: string): unknown[] {
  return []
}
