import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { Store } from '../../persistence/loading-store/store'
import { registerLocalhostLabel } from './register-localhost-label'
export function registerLocalhostWorktreeLabelHandlers(
  store: Store,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('localhostWorktreeLabels:register', (_event, rawArgs: unknown) =>
    registerLocalhostLabel(store, rawArgs)
  )
}
