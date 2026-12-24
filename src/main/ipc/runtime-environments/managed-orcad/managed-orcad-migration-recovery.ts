import type { KnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'

export type ManagedOrcadMigrationRecoveryHost = {
  hasLegacyRelayBridgedLeases: (targetId: string) => boolean
  isLegacyRelayBridgeRunning: (targetId: string) => boolean
  startLegacyRelayBridge: (targetId: string) => Promise<void>
  isConnectInFlight: (targetId: string) => boolean
  isTransportConnected: (targetId: string) => boolean
  connectAutomatic: (targetId: string) => Promise<unknown>
  publishAutomationsLeftDisabled: (targetId: string, environmentId: string, count: number) => void
}

export function installManagedOrcadMigrationRecoveryHost(
  _host: ManagedOrcadMigrationRecoveryHost | null
): void {}

export function restoreManagedHostLegacyMigrationState(
  _userDataPath: string,
  _environment: KnownRuntimeEnvironment,
  _serving?: unknown
): void {}
