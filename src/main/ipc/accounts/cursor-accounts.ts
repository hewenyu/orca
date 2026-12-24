import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'

export function registerCursorAccountHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('cursorAccounts:getStatus', () => ({ signedIn: false, email: null }))
}
