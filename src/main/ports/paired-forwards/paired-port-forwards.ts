import type { PortForwardEntry } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { SessionForwardRemoval } from './paired-port-forward-sessions'
import type { PairedPortForwardStore } from './paired-port-forward-saved'
import type { PairedPortForwardDial } from './paired-port-forward-tunnel'

export type PairedPortForwardsDeps = {
  resolveConnection: (
    environmentId: string,
    options?: { prepare?: boolean; background?: boolean }
  ) => Promise<PairedPortForwardDial>
  onChanged: (environmentId: string) => void
  saved?: PairedPortForwardStore
}

export type ForwardSpec = {
  localPort: number
  remoteHost: string
  remotePort: number
  environmentId: string
  label?: string
}

export function configurePairedPortForwards(_next: PairedPortForwardsDeps): void {}

export function listPairedPortForwards(_id?: string): PortForwardEntry[] {
  return []
}

export function pairedPortForwardEnvironmentIds(): string[] {
  return []
}

export async function addPairedPortForward(_spec: ForwardSpec): Promise<PortForwardEntry> {
  throw new Error('Remote port forwarding is disabled.')
}

export async function updatePairedPortForward(
  _spec: ForwardSpec & { id: string }
): Promise<PortForwardEntry> {
  throw new Error('Remote port forwarding is disabled.')
}

export async function removePairedPortForward(
  _id: string,
  _only?: SessionForwardRemoval
): Promise<{ removed: boolean }> {
  return { removed: false }
}

export async function ensurePairedPortForward(_args: {
  environmentId: string
  remoteHost?: string
  remotePort: number
  preferredLocalPort?: number
  label?: string
  sessionId?: string
  session?: string
  verify?: boolean
}): Promise<PortForwardEntry> {
  throw new Error('Remote port forwarding is disabled.')
}

export async function restorePairedPortForwards(_environmentId: string): Promise<void> {}
export async function closePairedPortForwards(_environmentId: string): Promise<void> {}
export async function forgetPairedPortForwards(_environmentId: string): Promise<void> {}
export function resetPairedPortForwardTunnel(_environmentId: string): void {}
export async function closeAllPairedPortForwards(): Promise<void> {}
