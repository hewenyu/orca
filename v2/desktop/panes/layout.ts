import { tr } from '../i18n/language'
import { batch, cleanup, computed, effect, signal, untracked, type Accessor } from 'nsh'
import { readWorkspaceLayoutStreamFrame } from '../../../src/shared/workspace-layout/published-layout/workspace-layout-stream-frames'
import { applyWorkspaceLayoutRecordChange } from '../../../src/shared/workspace-layout/published-layout/workspace-layout-records'
import { makePaneKey } from '../../../src/shared/workspace-layout/stable-pane-id'
import type {
  PublishedTab,
  PublishedWorkspaceLayout
} from '../../../src/shared/workspace-layout/published-layout/workspace-layout-published'
import type { RuntimeRpcClient } from '../runtime'
import type { Documents } from '../editor/buffers'
import { dockSelection } from './selection'
import type { preferences } from '../shell/preferences'
import { record } from '../shell/catalog'

export type Direction = 'left' | 'right' | 'up' | 'down'
export type Tab = PublishedTab

export function subscribeLayouts(client: RuntimeRpcClient, fail: (error: unknown) => void) {
  const layouts = signal(new Map<string, PublishedWorkspaceLayout>())
  const ready = signal(false)
  let generation = 0
  let seq = 0
  let epoch: string | undefined
  let stop: (() => Promise<void>) | undefined
  function start() {
    const current = ++generation
    void stop?.().catch(fail)
    ready.set(false)
    stop = client.subscribe(
      'layout.subscribe',
      { workspaces: 'all' },
      (value) => {
        if (current !== generation) {
          return
        }
        const frame = readWorkspaceLayoutStreamFrame(value)
        if (!frame || frame.type === 'end') {
          fail(new Error(tr('Workspace layout stream ended. Reconnect to refresh.')))
          return
        }
        if (frame.type === 'snapshot') {
          epoch = frame.epoch
          seq = frame.seq ?? 0
          batch(() => {
            layouts.set(new Map(frame.workspaces.map((item) => [item.key, item.layout])))
            ready.set(true)
          })
          return
        }
        if (frame.type === 'records' && (frame.epoch !== epoch || frame.seq !== seq + 1)) {
          start()
          return
        }
        const next = new Map(layouts())
        if (frame.type === 'records') {
          for (const delta of frame.workspaces) {
            const layout = applyWorkspaceLayoutRecordChange(next.get(delta.key), delta)
            if (layout) {
              next.set(delta.key, layout)
            } else {
              next.delete(delta.key)
            }
          }
        } else if (frame.type === 'workspace') {
          next.set(frame.key, frame.layout)
        } else {
          next.delete(frame.key)
        }
        if (frame.seq !== undefined) {
          seq = frame.seq
        }
        layouts.set(next)
      },
      fail
    )
  }
  start()
  cleanup(() => {
    generation++
    void stop?.().catch(() => {})
  })
  return { layouts, ready, reload: start }
}
export function createDock(
  client: RuntimeRpcClient,
  workspace: Accessor<string>,
  prefs: ReturnType<typeof preferences>,
  documents: Documents,
  fail: (error: unknown) => void
) {
  const stream = subscribeLayouts(client, fail)
  const layout = computed(() => stream.layouts().get(workspace()))
  const ready = computed(() => prefs.loaded() && stream.ready())
  const selection = dockSelection(
    client,
    workspace,
    layout,
    prefs.selection,
    ready,
    documents,
    fail
  )
  const { group, focus } = selection
  async function command(type: string, params: Record<string, unknown>, id = workspace()) {
    if (!id) {
      throw new Error(tr('Select a workspace first.'))
    }
    const reply = await client.call('layout.apply', {
      command: { type, workspace: id, ...params },
      durable: true
    })
    if (!record(reply) || !reply.ok) {
      throw new Error(
        record(reply) && typeof reply.message === 'string'
          ? reply.message
          : tr('Cannot apply {{action}} to the active workspace.', { action: type })
      )
    }
    const value = record(reply.result) ? reply.result : {}
    if (Array.isArray(value.refused) && value.refused.length) {
      throw new Error(tr('The runtime declined to close this tab.'))
    }
    return value
  }
  function startPane(tabId: string, leafId: string, id = workspace(), restart = false) {
    return command(
      restart ? 'restartPane' : 'startPane',
      { tabId, paneKey: makePaneKey(tabId, leafId) },
      id
    )
  }
  async function emptyGroup(besideGroupId: string, direction: Direction) {
    const id = workspace()
    const groupId = crypto.randomUUID()
    await command('createEmptyGroup', { groupId, split: { besideGroupId, direction } }, id)
    focus(groupId, undefined, id)
  }
  async function newTerminal(
    groupId = group(),
    direction?: Direction,
    initial = false,
    launchAgent?: string
  ) {
    const id = workspace()
    const tabId = crypto.randomUUID()
    const leafId = crypto.randomUUID()
    const target = direction ? crypto.randomUUID() : groupId || crypto.randomUUID()
    const result = await command(
      'createTerminalTab',
      {
        creation: launchAgent ? { launchAgent } : undefined,
        tabId,
        leafId,
        groupId: target,
        initial: initial ? 'activation' : undefined,
        split: direction ? { besideGroupId: groupId, direction } : undefined
      },
      id
    )
    if (result.tabId !== tabId) {
      return
    }
    focus(target, tabId, id, leafId)
    await startPane(tabId, leafId, id)
  }
  async function splitPane(tabId: string, leafId: string, direction: 'horizontal' | 'vertical') {
    const newLeafId = crypto.randomUUID()
    const id = workspace()
    const owner = layout()?.groups.find((g) => g.tabIds.includes(tabId))?.id
    await command('splitPane', { tabId, leafId, newLeafId, direction }, id)
    if (owner) {
      focus(owner, tabId, id, newLeafId)
    }
    await startPane(tabId, newLeafId, id)
  }
  const activated = new Set<string>()
  effect(() => {
    const id = workspace()
    if (!id || !ready() || activated.has(id)) {
      return
    }
    activated.add(id)
    untracked(() => {
      if (!layout()?.groups.length && !layout()?.tabs.length) {
        void newTerminal('', undefined, true).catch(fail)
      }
    })
  })
  return {
    layout,
    expanded: signal(''),
    openTabs: () => new Set([...stream.layouts().values()].flatMap((l) => l.tabs.map((t) => t.id))),
    layoutFor: (id: string) => stream.layouts().get(id),
    ...selection,
    command,
    newTerminal,
    emptyGroup,
    startPane,
    splitPane,
    ready,
    reload: stream.reload
  }
}
