import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { CopilotAccountStatus } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

const DISABLED_COPILOT_STATUS: CopilotAccountStatus = {
  signedIn: false,
  login: null,
  host: null,
  planType: null,
  source: null,
  mismatchLogin: null,
  error: null
}

export function registerCopilotAccountHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('copilotAccounts:getStatus', () => DISABLED_COPILOT_STATUS)
}
