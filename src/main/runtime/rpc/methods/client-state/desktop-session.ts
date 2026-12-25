import {
  DesktopSessionClose,
  DesktopSessionEntries,
  DesktopSessionGet,
  DesktopSessionPatch,
  DesktopSessionRehydration,
  DesktopSessionSet
} from '../../../../../shared/rpc-contract/client-ui/desktop-session-params'
import { MAIN_WINDOW_KEY } from '../../../../../shared/window-ownership/window-claims'
import { markAgentLaunchesClosedByUser } from '../../../../agent-launch/agent-launch-pane-attachment'
import { desktopSession } from './desktop-session-window'
import { visibleSessionHostIds } from '../../../../persistence/migrating-orcad-catalog/retained-source/orcad-retained-source-session'
import { savedWorkspaceMembershipState } from '../../../../persistence/profile-save-domains'
import { defineMethod, defineStreamingMethod, notShared } from '../../core'
import { desktop, listen } from './personal'

const read = notShared('workspace')
const write = notShared('settings-write')
export const DESKTOP_SESSION_METHODS = [
  defineMethod({
    name: 'session.listHostIds',
    ...read,
    params: null,
    handler: (_, ctx) => {
      const store = desktop(ctx).requireStore()
      if (!store.getWorkspaceSessionHostIds || !store.getSshTargets) {
        throw new Error('Host catalog unavailable')
      }
      return visibleSessionHostIds(
        { getSshTargets: store.getSshTargets.bind(store) },
        store.getWorkspaceSessionHostIds()
      )
    }
  }),
  defineMethod({
    name: 'session.flush',
    ...write,
    params: null,
    handler: async (_, ctx) => {
      const store = desktop(ctx).requireStore()
      if (!store.flushPendingOrThrowAsync) {
        throw new Error('Session persistence unavailable')
      }
      await store.flushPendingOrThrowAsync({ trackedOnly: true })
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'session.get',
    ...read,
    params: DesktopSessionGet,
    handler: (options, ctx) => desktopSession(ctx).read(options, ctx.signal)
  }),
  defineMethod({
    name: 'session.set',
    ...write,
    params: DesktopSessionSet,
    handler: ({ state, view }, ctx) =>
      desktopSession(ctx).write((writer, sender, stored) =>
        writer.set(
          sender,
          {
            ...state,
            terminalTopologyRevisionByRepoId: stored.terminalTopologyRevisionByRepoId,
            tabListChangedAtByWorktree: stored.tabListChangedAtByWorktree
          },
          'local',
          { view, relays: 'separate' }
        )
      )
  }),
  defineMethod({
    name: 'session.patch',
    ...write,
    params: DesktopSessionPatch,
    handler: ({ patch, view }, ctx) =>
      desktopSession(ctx).write((writer, sender) => writer.patch(sender, patch, 'local', view))
  }),
  defineMethod({
    name: 'session.patchEntries',
    ...write,
    params: DesktopSessionEntries,
    handler: ({ entries, fields, view }, ctx) =>
      desktopSession(ctx).write((writer, sender) =>
        writer.patchEntries(sender, { entries, fields }, 'local', view)
      )
  }),
  defineMethod({
    name: 'session.confirmRehydration',
    ...write,
    params: DesktopSessionRehydration,
    handler: ({ workspaceKeys }, ctx) => {
      desktopSession(ctx)
      ctx.runtime.windowOwnership.runtimeRehydration?.markWorkspacesHydrated(
        MAIN_WINDOW_KEY,
        'local',
        workspaceKeys
      )
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'session.releaseRehydrationBarrier',
    ...write,
    params: null,
    handler: (_, ctx) => {
      desktopSession(ctx)
      ctx.runtime.windowOwnership.runtimeRehydration?.releasePartition(
        MAIN_WINDOW_KEY,
        'local',
        'renderer-rehydration-failed'
      )
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'session.closeTerminalSurface',
    ...write,
    params: DesktopSessionClose,
    handler: async (args, ctx) => {
      desktopSession(ctx)
      const { runtime } = ctx
      const workspace = runtime.resolveWorkspaceIdentity(args.worktreeId)
      if (
        runtime.windowOwnership.groups.ownerOfTab(workspace, args.target.tabId) !== MAIN_WINDOW_KEY
      ) {
        throw new Error('Terminal belongs to another window')
      }
      if (args.reason === 'user') {
        markAgentLaunchesClosedByUser(args.worktreeId, args.target)
      }
      await runtime.closeTerminalSurfaceFromRenderer(args)
      return { ok: true }
    }
  }),
  defineStreamingMethod({
    name: 'catalog.subscribe',
    ...read,
    params: null,
    handler: async (_, ctx, emit) => {
      const store = desktop(ctx).requireStore()
      const subscribe = store.onStateWritten?.bind(store)
      if (!subscribe) {
        throw new Error('Catalog unavailable')
      }
      const update = () => emit({ type: 'changed' })
      emit({ type: 'ready' })
      await listen(ctx, () =>
        subscribe((domains, options) => {
          if (savedWorkspaceMembershipState(domains, options)) {
            update()
          }
        })
      )
    }
  })
]
