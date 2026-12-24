import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../providers/accounts/disabled-rate-limit-service'

export function registerDeepSeekCredentialsHandlers(
  _rateLimits: RateLimitService | null,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('deepseekCredentials:getStatus', () => ({ apiKeyConfigured: false }))
  ipc.handle('deepseekCredentials:saveApiKey', () => ({ apiKeyConfigured: false }))
  ipc.handle('deepseekCredentials:clearApiKey', () => ({ apiKeyConfigured: false }))
}
