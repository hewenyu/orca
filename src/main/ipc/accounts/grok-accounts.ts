import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'

export function registerGrokAccountHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('grokAccounts:getStatus', () => ({ signedIn: false, email: null }))
}
