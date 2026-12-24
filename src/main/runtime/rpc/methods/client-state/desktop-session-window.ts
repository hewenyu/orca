import { MAIN_WINDOW_KEY } from '../../../../../shared/window-ownership/window-claims'
import type { WorkspaceSessionState } from '../../../../../shared/workspace-session/workspace-session-state-types'
import {
  createWindowSessionWriter,
  type WindowSessionStore
} from '../../../../persistence/window-session-writer'
import { projectWindowSessionForRead } from '../../../window-ownership/window-view-session-read-projection'
import type { RuntimeStore } from '../../../construction/runtime-store-contract'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { InvalidArgumentError, type RpcContext } from '../../core'
import { desktop } from './personal'

const windows = new WeakMap<object, ReturnType<typeof createDesktopWindow>>()
const sender = { windowKey: MAIN_WINDOW_KEY, windowKind: 'nsh' }
const host = 'local'

function supportsSession(store: RuntimeStore): store is RuntimeStore & WindowSessionStore {
  return Boolean(
    store.getWorkspaceSession && store.setWorkspaceSession && store.patchWorkspaceSession
  )
}

function createDesktopWindow(runtime: OrcaRuntimeService) {
  const store = runtime.requireStore()
  if (!supportsSession(store)) {
    throw new Error('Session persistence unavailable')
  }
  const writer = createWindowSessionWriter(store, runtime, () =>
    Boolean(runtime.remoteServerLayouts?.isRuntimePartitionFrozen(host))
  )
  let baseline: WorkspaceSessionState | undefined
  const ownership = runtime.windowOwnership
  return {
    async read(
      options: { workspaceKeys?: string[]; deferHydrationConfirm?: boolean },
      signal?: AbortSignal
    ) {
      await ownership.ready
      signal?.throwIfAborted()
      const stored = store.getWorkspaceSession(host)
      const projected = projectWindowSessionForRead(
        stored,
        host,
        MAIN_WINDOW_KEY,
        (ws) => ownership.ownerOf(ws),
        ownership.hasSecondaryClaims(),
        ownership.getWindowView(MAIN_WINDOW_KEY),
        (key, ws) => ownership.shareOf(key, ws),
        options.workspaceKeys ? new Set(options.workspaceKeys) : undefined
      )
      writer.noteHydrated(MAIN_WINDOW_KEY, projected)
      if (!options.workspaceKeys) {
        baseline = stored
        if (!options.deferHydrationConfirm) {
          ownership.runtimeRehydration?.markPartitionHydrated(MAIN_WINDOW_KEY, host)
        }
      }
      return projected
    },
    write<T>(fn: (w: typeof writer, owner: typeof sender, stored: WorkspaceSessionState) => T): T {
      if (!baseline || baseline !== store.getWorkspaceSession(host)) {
        throw new InvalidArgumentError('Session changed. Read session.get before saving.')
      }
      const result = fn(writer, sender, baseline)
      baseline = store.getWorkspaceSession(host)
      return result
    }
  }
}

export function desktopSession(ctx: RpcContext) {
  const runtime = desktop(ctx)
  const scope = ctx.localDesktopConnection
  if (!scope) {
    throw new InvalidArgumentError('Local desktop connection required')
  }
  let window = windows.get(scope)
  if (!window) {
    window = createDesktopWindow(runtime)
    windows.set(scope, window)
  }
  return window
}
