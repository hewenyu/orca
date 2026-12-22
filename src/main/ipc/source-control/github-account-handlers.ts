import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import { getAuthenticatedViewer } from '../../github/client/fetch/authenticated-viewer'

export function registerGitHubAccountHandlers(ipc: IpcHandleRegistrar): void {
  ipc.handle('gh:viewer', () => getAuthenticatedViewer())
}
