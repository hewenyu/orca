import { ipcMain } from 'electron'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { DesktopPairingNotification } from '../../shared/remote-runtime/pairing/desktop-pairing-notification'
import type { MobileRelayStatusDetail } from '../../shared/remote-runtime/relay/mobile-relay-status'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'
import {
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE,
  remotePairingDisabledMessage
} from '../../shared/personal/phase1-surface-policy'

const LAZY_MOBILE_CHANNELS = [
  'mobile:listNetworkInterfaces',
  'mobile:getPairingQR',
  'mobile:getRuntimePairingUrl',
  'mobile:listDevices',
  'mobile:listRuntimeAccessGrants',
  'mobile:revokeDevice',
  'mobile:revokeRuntimeAccess',
  'mobile:getWindowsFirewallStatus',
  'mobile:repairWindowsFirewall',
  'mobile:openWindowsNetworkSettings',
  'mobile:getRelayStatus'
] as const

export function registerLazyMobileHandlers(
  rpcServer: OrcaRuntimeRpcServer,
  dependencies: {
    getRelayStatus: () => MobileRelayStatusDetail
    consumePendingUnpairedDeviceAuthFailure: (webContentsId: number) => boolean
    consumePendingPairingNotifications: (webContentsId: number) => DesktopPairingNotification[]
  }
): void {
  if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
    ipcMain.handle('mobile:consumePendingUnpairedDeviceAuthFailure', () => false)
    ipcMain.handle('mobile:consumePendingPairingNotifications', () => [])
    ipcMain.handle('mobile:listNetworkInterfaces', () => ({ interfaces: [] }))
    ipcMain.handle('mobile:getPairingQR', () => ({
      available: false as const,
      reason: PHASE1_STRIPPED_SURFACE_CODE,
      guidance: remotePairingDisabledMessage()
    }))
    ipcMain.handle('mobile:getRuntimePairingUrl', () => ({ available: false as const }))
    ipcMain.handle('mobile:listDevices', () => ({ devices: [] }))
    ipcMain.handle('mobile:listRuntimeAccessGrants', () => ({ grants: [] }))
    ipcMain.handle('mobile:revokeDevice', () => ({ revoked: false }))
    ipcMain.handle('mobile:revokeRuntimeAccess', () => ({ revoked: false }))
    ipcMain.handle('mobile:getWindowsFirewallStatus', () => ({
      supported: false,
      rulePresent: false,
      blocked: false
    }))
    ipcMain.handle('mobile:repairWindowsFirewall', () => ({
      ok: false as const,
      reason: 'unsupported' as const
    }))
    ipcMain.handle('mobile:openWindowsNetworkSettings', () => false)
    ipcMain.handle('mobile:getRelayStatus', (): MobileRelayStatusDetail => ({ status: 'offline' }))
    return
  }
  ipcMain.handle('mobile:consumePendingUnpairedDeviceAuthFailure', (event) => {
    if (event.sender.isDestroyed() || event.sender.getType() !== 'window') {
      return false
    }
    return dependencies.consumePendingUnpairedDeviceAuthFailure(event.sender.id)
  })
  ipcMain.handle('mobile:consumePendingPairingNotifications', (event) => {
    if (event.sender.isDestroyed() || event.sender.getType() !== 'window') {
      return []
    }
    return dependencies.consumePendingPairingNotifications(event.sender.id)
  })
  registerLazyIpcHandleGroup(LAZY_MOBILE_CHANNELS, async (ipc) => {
    const { registerMobileHandlers } = await import('./mobile')
    registerMobileHandlers(rpcServer, { getRelayStatus: dependencies.getRelayStatus }, ipc)
  })
}
