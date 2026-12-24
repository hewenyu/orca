import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'

export function registerOrcadLeaveBehindHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('runtimeEnvironments:allowOrcadMoveLeavingBehind', () => {
    throw new Error('Managed remote servers are disabled.')
  })
}
