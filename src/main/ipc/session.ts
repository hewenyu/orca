import { ipcMain } from 'electron'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { createWindowSessionWriter } from '../persistence/window-session-writer'
import type { WindowSessionSetOptions } from '../persistence/window-save-relay-ownership'
import {
  isSessionPartitionFenced,
  registerSessionCloseTerminalSurfaceHandler,
  registerSessionReadAndFlushHandlers,
  resolveFullWindowSender
} from './session-write-trace'
import type {
  WorkspaceSessionPatch,
  WorkspaceSessionState
} from '../../shared/workspace-session/workspace-session-state-types'
import type { WorkspaceSessionEntriesPatch } from '../../shared/workspace-session/workspace-session-entries-patch'

export function registerSessionHandlers(store: Store, runtime: OrcaRuntimeService): void {
  const writer = createWindowSessionWriter(store, runtime, (hostId) =>
    isSessionPartitionFenced(store, runtime, hostId)
  )
  registerSessionReadAndFlushHandlers(store, runtime, writer.noteHydrated)

  ipcMain.handle(
    'session:set',
    (
      event,
      args: WorkspaceSessionState,
      hostId?: string | null,
      options?: WindowSessionSetOptions
    ) => writer.set(resolveFullWindowSender(event), args, hostId, options)
  )
  ipcMain.handle(
    'session:patch',
    (event, args: WorkspaceSessionPatch, hostId?: string | null, view?: unknown) => {
      writer.patch(resolveFullWindowSender(event), args, hostId, view)
    }
  )
  ipcMain.handle(
    'session:patch-entries',
    (event, args: WorkspaceSessionEntriesPatch, hostId?: string | null, view?: unknown) =>
      writer.patchEntries(resolveFullWindowSender(event), args, hostId, view)
  )
  registerSessionCloseTerminalSurfaceHandler(runtime)
}
