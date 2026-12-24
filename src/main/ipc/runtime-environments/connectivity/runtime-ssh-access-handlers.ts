import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'

export function registerRuntimeSshAccessHandlers(
  _options: {
    getUserDataPath: () => string
    invalidateTransport: (environmentId: string) => void | Promise<void>
  },
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('runtimeEnvironments:linkSshAccess', () => {
    throw new Error('Remote SSH access is disabled.')
  })
  ipc.handle('runtimeEnvironments:unlinkSshAccess', () => {
    throw new Error('Remote SSH access is disabled.')
  })
}
