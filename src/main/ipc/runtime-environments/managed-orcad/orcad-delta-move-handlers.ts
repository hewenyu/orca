import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'

const DISABLED = (): never => {
  throw new Error('Managed remote servers are disabled.')
}

export function registerOrcadDeltaMoveHandlers(
  _getUserDataPath: () => string,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('runtimeEnvironments:previewOrcadDeltaMove', DISABLED)
  ipc.handle('runtimeEnvironments:moveOrcadDelta', DISABLED)
  ipc.handle('runtimeEnvironments:keepOrcadServerVersion', DISABLED)
}
