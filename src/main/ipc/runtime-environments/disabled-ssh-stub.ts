import type {
  SshConnectionState,
  SshManagedServerStatus,
  SshTarget
} from '../../../shared/remote-runtime/ssh/ssh-types'

export type SshTargetRegistryStore = {
  getTargets: () => SshTarget[]
  getTarget: (id: string) => SshTarget | undefined
  getSshTarget: (id: string) => SshTarget | undefined
  getSshTargets: () => SshTarget[]
}

export type SshConnectionManagerStub = {
  getConnection: (targetId: string) =>
    | {
        isConnected: () => boolean
        getMux: () => null
        getState: () => SshConnectionState
      }
    | undefined
  getAllStates: () => Map<string, SshConnectionState>
  getState: (targetId: string) => SshConnectionState | undefined
}

export type LegacyRelayBridgeStub = {
  closeLegacyRelayPane: (ptyId: string) => Promise<void>
  stopLegacyRelayPaneAndWait: (
    ptyId: string,
    deadline?: number
  ) => Promise<'reported' | 'absent' | boolean | null>
}

export function getSshTargetRegistryStore(): SshTargetRegistryStore | null {
  return null
}

export function getRegisteredSshState(_targetId: string): SshConnectionState | undefined {
  return undefined
}

export function listRegisteredSshTargets(): SshTarget[] {
  return []
}

export function getSshConnectionManager(): SshConnectionManagerStub | null {
  return null
}

export function getSshHostServerStatus(_targetId: string): SshManagedServerStatus | undefined {
  return undefined
}

export function setSshHostServerStatus(
  _targetId: string,
  _status: SshManagedServerStatus | undefined
): void {}

export function isDirectSshReconnectTarget(_targetId: string, _host?: unknown): boolean {
  return false
}

export function isManagedOrcadSshTarget(_target: unknown): boolean {
  return false
}

export function isRuntimeOwnedSshTarget(_target: unknown): boolean {
  return false
}

export function getRuntimeOwnedSshTargetId(_runtimeId: string): string | null {
  return null
}

export function assertSshMutationExpectation(..._args: unknown[]): void {}

export function getSshConnectionGeneration(..._args: unknown[]): number | undefined {
  return undefined
}

export function forgetSshConnectionGeneration(_targetId: string): void {}

export function isCurrentSshProviderAuthority(..._args: unknown[]): boolean {
  return false
}

export function getSshProviderAuthority(..._args: unknown[]): Record<string, unknown> | undefined {
  return undefined
}

export function registerSshProviderRequestAbort(
  _targetId: unknown,
  _controller: AbortController
): () => void {
  return () => {}
}

export function isSshRequestOutcomeUnverifiable(_error: unknown): boolean {
  return false
}

export function plainSshTerminalTargetIds(): string[] {
  return []
}

export function hasPlainSshTerminalSessions(): boolean {
  return false
}

export function isLegacyRelayBridgedPty(_ptyId: string): boolean {
  return false
}

export async function loadLegacyRelayBridge(): Promise<LegacyRelayBridgeStub> {
  return {
    closeLegacyRelayPane: async () => {},
    stopLegacyRelayPaneAndWait: async () => false
  }
}

export function setSshHostAsleepCheck(_check: ((targetId: string) => boolean) | null): void {}

export function isSshUserDisconnected(_targetId: string | null | undefined): boolean {
  return false
}

export function sshUserDisconnectCount(_targetId: string | null | undefined): number {
  return 0
}

export function fingerprintRuntimeSshTarget(_target: SshTarget): string {
  return ''
}

export function clearSshCredentialDeclinedForEnvironment(..._args: unknown[]): void {}

export function managedOrcadRefusalNeedingUserCode(_error: unknown): null {
  return null
}

export function disconnectManagedHostOfEnvironmentForUser(..._args: unknown[]): void {}
export function disconnectRuntimeEnvironmentForUser(..._args: unknown[]): void {}
export function liftSshUserDisconnectForEnvironment(..._args: unknown[]): void {}
export function holdLaunchReconnectOptOuts(..._args: unknown[]): void {}
export function setManagedOrcadPairingRepairedListener(_listener: unknown): void {}
export function forgetManagedOrcadAutomaticFailures(..._args: unknown[]): void {}
