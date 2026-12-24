import type {
  WslHostServerStop,
  WslHostStatus
} from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { WslHostPhoneReach } from './wsl-host-gate'

export type WslHostServiceStub = {
  hasServerFiles: () => boolean
  isKnownDistro: (distro: string) => Promise<boolean>
  connect: (environmentId: string, options?: unknown) => Promise<void>
  remove: (environmentId: string) => Promise<WslHostServerStop>
  getStatuses: () => readonly WslHostStatus[]
  recordForEnvironment: (environmentId: string) => { distro: string } | undefined
}

export type WslHostPhoneGateStub = {
  reachAll: (environmentIds?: readonly string[]) => Promise<Map<string, WslHostPhoneReach>>
  reach: (environmentId: string) => Promise<WslHostPhoneReach>
}

export function getWslHostService(): WslHostServiceStub | null {
  return null
}

export function getWslHostPhoneGate(): WslHostPhoneGateStub | null {
  return null
}

export function onWslHostStatusesChanged(_listener: () => void): () => void {
  return () => {}
}
