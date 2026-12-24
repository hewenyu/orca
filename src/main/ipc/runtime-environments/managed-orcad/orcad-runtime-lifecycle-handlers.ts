import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'

export function registerOrcadRuntimeLifecycleHandlers(
  _options: { getUserDataPath: () => string },
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('runtimeEnvironments:deployOrcad', () => {
    throw new Error('Managed remote servers are disabled.')
  })
  ipc.handle('runtimeEnvironments:getOrcadStatus', () => {
    throw new Error('Managed remote servers are disabled.')
  })
}

export function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required.`)
  }
  return value.trim()
}
