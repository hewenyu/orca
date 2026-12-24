import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../providers/accounts/disabled-rate-limit-service'

type CredentialRateLimits = Pick<
  RateLimitService,
  'invalidateOpenCodeGoCredentialState' | 'refresh'
>

export function registerOpenCodeGoCredentialsHandlers(
  _rateLimits: CredentialRateLimits | null,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('opencodeGoCredentials:getStatus', () => ({ apiKeyConfigured: false }))
  ipc.handle('opencodeGoCredentials:saveApiKey', () => ({ apiKeyConfigured: false }))
  ipc.handle('opencodeGoCredentials:clearApiKey', () => ({ apiKeyConfigured: false }))
}
