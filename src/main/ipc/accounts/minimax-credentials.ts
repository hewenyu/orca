import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../providers/accounts/disabled-rate-limit-service'

export function registerMiniMaxCredentialsHandlers(
  _rateLimits: RateLimitService | null,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('minimaxCredentials:getStatus', () => ({
    cookieConfigured: false,
    apiKeyConfigured: false
  }))
  ipc.handle('minimaxCredentials:saveCookie', () => ({
    cookieConfigured: false,
    apiKeyConfigured: false
  }))
  ipc.handle('minimaxCredentials:clearCookie', () => ({
    cookieConfigured: false,
    apiKeyConfigured: false
  }))
  ipc.handle('minimaxCredentials:saveApiKey', () => ({
    cookieConfigured: false,
    apiKeyConfigured: false
  }))
  ipc.handle('minimaxCredentials:clearApiKey', () => ({
    cookieConfigured: false,
    apiKeyConfigured: false
  }))
}
