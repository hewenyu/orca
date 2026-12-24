import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../providers/accounts/disabled-rate-limit-service'

export function registerZcodePlanCredentialsHandlers(
  _rateLimits: RateLimitService | null,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('zcodePlanCredentials:getStatus', () => ({ apiKeyConfigured: false }))
  ipc.handle('zcodePlanCredentials:saveApiKey', () => ({ apiKeyConfigured: false }))
  ipc.handle('zcodePlanCredentials:clearApiKey', () => ({ apiKeyConfigured: false }))
}
