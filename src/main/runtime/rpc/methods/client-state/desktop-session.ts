import { visibleSessionHostIds } from '../../../../persistence/migrating-orcad-catalog/retained-source/orcad-retained-source-session'
import { savedWorkspaceRoutingCatalog } from '../../../../persistence/profile-save-domains'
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
    params: null,
    handler: (_, ctx) => desktop(ctx).getWorkspaceSessionForHost('local')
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
          if (savedWorkspaceRoutingCatalog(domains, options)) {
            update()
          }
        })
      )
    }
  })
]
