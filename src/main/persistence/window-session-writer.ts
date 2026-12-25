import type { Store } from './loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { createWindowSessionFencer } from '../runtime/window-ownership/window-view-session-fencer'
import { runWithDraftWriteWindow } from '../runtime/terminal/surface/window-layout-editor-drafts'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId
} from '../../shared/execution-host/execution-host'
import { advanceSavedPartitionForViewWrite } from '../runtime/terminal/surface/saved-partition-layout-cache'
import { windowViewPatchForMain, windowViewSaveForMain } from './window-save-view'
import { windowWrittenWorkspaces } from './window-session-written-workspaces'
import {
  parseWindowViewRecord,
  type WindowViewRecord
} from '../../shared/workspace-layout/persistence/window-view-record'
import {
  windowSaveKeepingRelayOwnership,
  type WindowSessionSetOptions
} from './window-save-relay-ownership'
import type { WorkspaceSessionSetResult } from '../../shared/workspace-session/desktop-relay-write'
import { isNoopWindowSessionPatch } from './window-session-patch-noop'
import type {
  WorkspaceSessionPatch,
  WorkspaceSessionState
} from '../../shared/workspace-session/workspace-session-state-types'
import {
  applyWorkspaceSessionEntriesPatch,
  storedDifferently,
  type WorkspaceSessionEntriesPatch,
  type WorkspaceSessionEntriesPatchResult
} from '../../shared/workspace-session/workspace-session-entries-patch'
import { windowSessionWrite, withoutTeammateWindowView } from './window-session-write'

import { recordSessionWriteTrace } from '../observability/session-write-trace'
import type { WindowWriteAttribution } from '../observability/window-write-attribution'

type WindowSessionStore = Pick<Store, 'getWorkspaceSession'> &
  Partial<Pick<Store, 'setWorkspaceSession' | 'patchWorkspaceSession'>>

export function createWindowSessionWriter(
  store: WindowSessionStore,
  runtime: OrcaRuntimeService,
  isFenced: (hostId?: string | null) => boolean
) {
  const replace = store.setWorkspaceSession?.bind(store)
  const update = store.patchWorkspaceSession?.bind(store)
  if (!replace || !update) {
    throw new Error('Session persistence unavailable')
  }
  const fencer = createWindowSessionFencer(runtime.windowOwnership, store)

  const reconnectFactsFor =
    typeof runtime.shutdownReconnectFactsFor === 'function'
      ? runtime.shutdownReconnectFactsFor.bind(runtime)
      : undefined
  const sessionForMain = (
    args: WorkspaceSessionState,
    hostId: string | null | undefined,
    view: WindowViewRecord | undefined
  ) =>
    windowViewSaveForMain(
      store.getWorkspaceSession(hostId),
      args,
      hostId,
      view,
      reconnectFactsFor,
      store
    )
  const patchForMain = (
    args: WorkspaceSessionPatch,
    hostId: string | null | undefined,
    entries: WorkspaceSessionEntriesPatch | undefined,
    view: WindowViewRecord | undefined
  ) => {
    const stored = store.getWorkspaceSession(hostId)
    const { patch, touched, unkept, partitionAdvance } = windowViewPatchForMain(
      stored,
      args,
      hostId,
      view,
      reconnectFactsFor,
      store,
      entries
    )
    return {
      save: patch,
      written: touched ? windowWrittenWorkspaces(stored, patch, touched, entries) : undefined,
      unkept,
      partitionAdvance
    }
  }

  const set = (
    sender: WindowWriteAttribution | null,
    args: WorkspaceSessionState,
    hostId?: string | null,
    options?: WindowSessionSetOptions
  ): WorkspaceSessionSetResult => {
    const senderWindowKey = sender?.windowKey ?? null
    const stored = !senderWindowKey || isFenced(hostId) ? null : store.getWorkspaceSession(hostId)
    const own = stored && windowSessionWrite(hostId, args, stored)
    if (!senderWindowKey || !stored || !own) {
      recordSessionWriteTrace({ op: 'set', hostId, outcome: 'skipped', sender })
      return { status: 'skipped' }
    }
    let rejectedForeign = false
    const fencedArgs = fencer.fenceState(stored, own, hostId, senderWindowKey, () => {
      rejectedForeign = true
    })
    const save = windowSaveKeepingRelayOwnership(stored, fencedArgs, 'set', options)
    const fencedView = fencer.fenceView(
      stored,
      withoutTeammateWindowView(parseWindowViewRecord(options?.view)),
      hostId,
      senderWindowKey
    )
    const next = sessionForMain(save, hostId, fencedView)
    runWithDraftWriteWindow(senderWindowKey, () => {
      replace(next, hostId)
    })
    recordSessionWriteTrace({
      op: 'set',
      hostId,
      outcome: 'applied',
      sender,
      rejectedForeign
    })
    return { status: 'applied' }
  }

  const patchWindowSession = (
    senderWindowKey: string,
    toPatch: (stored: WorkspaceSessionState) => WorkspaceSessionPatch,
    hostId: string | null | undefined,
    entries?: WorkspaceSessionEntriesPatch,
    view?: WindowViewRecord
  ): Omit<WorkspaceSessionEntriesPatchResult, 'normalizedFields'> & {
    unkept?: Record<string, string[]>
  } => {
    const stored = isFenced(hostId) ? null : store.getWorkspaceSession(hostId)
    const own = stored && windowSessionWrite(hostId, toPatch(stored), stored, entries)
    if (!stored || !own) {
      return { status: 'skipped' }
    }
    const fencedView = fencer.fenceView(
      stored,
      withoutTeammateWindowView(view),
      hostId,
      senderWindowKey
    )
    const args = windowSaveKeepingRelayOwnership(stored, own, 'patch')
    const { save, written, unkept, partitionAdvance } = patchForMain(
      args,
      hostId,
      entries,
      fencedView
    )
    if (Object.keys(save).length === 0 || isNoopWindowSessionPatch(stored, save)) {
      return { status: 'unchanged', ...(unkept ? { unkept } : {}) }
    }
    runWithDraftWriteWindow(senderWindowKey, () => {
      update(save, hostId, written)
    })
    if (partitionAdvance) {
      advanceSavedPartitionForViewWrite({
        hostId: normalizeExecutionHostId(hostId) ?? LOCAL_EXECUTION_HOST_ID,
        previousSession: stored,
        nextSession: store.getWorkspaceSession(hostId),
        owner: store,
        desktopViewMaps: partitionAdvance.desktopViewMaps,
        facts: partitionAdvance.facts,
        changedWorkspaces: partitionAdvance.changedWorkspaces
      })
    }
    return { status: 'applied', ...(unkept ? { unkept } : {}) }
  }

  // `view`: the window's view record of the workspaces main owns (main-owned layouts).
  const patch = (
    sender: WindowWriteAttribution | null,
    args: WorkspaceSessionPatch,
    hostId?: string | null,
    view?: unknown
  ): WorkspaceSessionEntriesPatchResult => {
    if (!sender || isFenced(hostId)) {
      recordSessionWriteTrace({ op: 'patch', hostId, outcome: 'skipped', sender })
      return { status: 'skipped' }
    }
    const stored = store.getWorkspaceSession(hostId)
    let rejectedForeign = false
    const fencedPatch = fencer.fencePatch(stored, args, hostId, sender.windowKey, () => {
      rejectedForeign = true
    })
    const result = patchWindowSession(
      sender.windowKey,
      () => fencedPatch,
      hostId,
      undefined,
      parseWindowViewRecord(view)
    )
    recordSessionWriteTrace({
      op: 'patch',
      hostId,
      outcome: result.status,
      sender,
      rejectedForeign
    })
    return { status: result.status }
  }

  // Changed keys only: rebuilt into whole fields from the stored partition, then saved as a patch.
  const patchEntries = (
    sender: WindowWriteAttribution | null,
    args: WorkspaceSessionEntriesPatch,
    hostId?: string | null,
    view?: unknown
  ): WorkspaceSessionEntriesPatchResult => {
    if (!sender || isFenced(hostId)) {
      recordSessionWriteTrace({ op: 'patch-entries', hostId, outcome: 'skipped', sender })
      return { status: 'skipped' }
    }
    const storedBefore = store.getWorkspaceSession(hostId)
    let rejectedForeign = false
    const fencedArgs = fencer.fenceEntriesPatch(
      storedBefore,
      args,
      hostId,
      sender.windowKey,
      () => {
        rejectedForeign = true
      }
    )
    const { unkept, ...result } = patchWindowSession(
      sender.windowKey,
      (stored) => applyWorkspaceSessionEntriesPatch(stored, fencedArgs),
      hostId,
      fencedArgs,
      parseWindowViewRecord(view)
    )
    recordSessionWriteTrace({
      op: 'patch-entries',
      hostId,
      outcome: result.status,
      sender,
      rejectedForeign
    })
    if (result.status === 'skipped') {
      return result
    }
    // Normalization, fences and main's sleep records can store something else, saved or not.
    const differ = storedDifferently(store.getWorkspaceSession(hostId), fencedArgs)
    // View facts main did not keep go again too: their layout fields never reach the comparison above.
    const normalizedEntries: Record<string, string[]> = { ...differ.entries }
    for (const [field, keys] of Object.entries(unkept ?? {})) {
      normalizedEntries[field] = [...new Set([...(normalizedEntries[field] ?? []), ...keys])]
    }
    return {
      ...result,
      ...(differ.fields.length > 0 ? { normalizedFields: differ.fields } : {}),
      ...(Object.keys(normalizedEntries).length > 0 ? { normalizedEntries } : {})
    }
  }

  return { set, patch, patchEntries, noteHydrated: fencer.noteHydrated }
}
