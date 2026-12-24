import { ipcMain } from 'electron'
import { RUNTIME_ENVIRONMENT_HANDLER_CHANNELS } from './runtime-environment-handler-channels'
import {
  PHASE1_STRIPPED_SURFACE_CODE,
  remotePairingDisabledMessage
} from '../../../shared/personal/phase1-surface-policy'

const EMPTY_LIST_CHANNELS = new Set<string>([
  'runtimeEnvironments:list',
  'runtimeEnvironments:desktopCreatedChatIds',
  'runtimeEnvironments:getStatusSnapshots',
  'runtimeEnvironments:listRelayedWslHosts',
  'runtimeEnvironments:listPortForwards',
  'runtimeEnvironments:listPendingOrcadMigrations',
  'runtimeEnvironments:takeRestoredPortForwardMoves'
])

const NOOP_CHANNELS = new Set<string>([
  'runtimeEnvironments:unsubscribe',
  'runtimeEnvironments:endPortForwardSession',
  'runtimeEnvironments:retryConnectionsNow',
  'runtimeEnvironments:bindTeammateView'
])

const RPC_RESPONSE_CHANNELS = new Set<string>([
  'runtimeEnvironments:call',
  'runtimeEnvironments:connect',
  'runtimeEnvironments:getStatus'
])

export function registerDisabledRuntimeEnvironmentHandlers(): void {
  for (const channel of RUNTIME_ENVIRONMENT_HANDLER_CHANNELS) {
    ipcMain.handle(channel, () => {
      if (EMPTY_LIST_CHANNELS.has(channel)) {
        return []
      }
      if (channel === 'runtimeEnvironments:wslHostSharesLoopback') {
        return false
      }
      if (NOOP_CHANNELS.has(channel)) {
        return undefined
      }
      if (RPC_RESPONSE_CHANNELS.has(channel)) {
        return {
          ok: false,
          error: {
            code: PHASE1_STRIPPED_SURFACE_CODE,
            message: remotePairingDisabledMessage()
          }
        }
      }
      throw Object.assign(new Error(remotePairingDisabledMessage()), {
        code: PHASE1_STRIPPED_SURFACE_CODE
      })
    })
  }
}
