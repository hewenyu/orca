import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'

export function registerOrcadRuntimeConversionHandlers(
  _getUserDataPath: () => string,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('runtimeEnvironments:convertSshHostToManagedOrcad', () => {
    throw new Error('Managed remote servers are disabled.')
  })
  ipc.handle('runtimeEnvironments:listPendingOrcadMigrations', () => [])
}
