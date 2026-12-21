import { ipcRenderer } from 'electron'
import type { DirectorApi, DirectorView } from '../../shared/director/contract'
import { subscribeToIpc } from './subscribe-to-ipc'

export const directorApi: DirectorApi = {
  request: (worktreeId, command) => ipcRenderer.invoke('director:request', worktreeId, command),
  onChange: (listener) =>
    subscribeToIpc('director:changed', (_event, worktreeId: string, view: DirectorView) => {
      listener(worktreeId, view)
    })
}
