import { computed, effect, type Accessor, type Signal } from 'nsh'
import type {
  PublishedWorkspaceLayout,
  PublishedTab
} from '../../../src/shared/workspace-layout/published-layout/workspace-layout-published'
import type { RuntimeRpcClient } from '../runtime'
import type { Documents } from '../editor/buffers'
import { record } from '../shell/catalog'

type View = {
  activeGroupId: string
  activeTabByGroup: Record<string, string>
  focusedLeafByTab: Record<string, string>
}
export type Selection = Record<string, View>

function strings(value: unknown) {
  return record(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (pair): pair is [string, string] => typeof pair[1] === 'string'
        )
      )
    : {}
}
export function readSelection(source: unknown): Selection {
  const result: Selection = {}
  if (record(source)) {
    for (const [key, value] of Object.entries(source)) {
      if (record(value) && typeof value.activeGroupId === 'string') {
        result[key] = {
          activeGroupId: value.activeGroupId,
          activeTabByGroup: strings(value.activeTabByGroup),
          focusedLeafByTab: strings(value.focusedLeafByTab)
        }
      }
    }
  }
  return result
}

function validView(layout: PublishedWorkspaceLayout, saved?: View): View {
  const activeTabByGroup: Record<string, string> = {}
  const focusedLeafByTab: Record<string, string> = {}
  for (const group of layout.groups) {
    const tabId = saved?.activeTabByGroup[group.id]
    const active = tabId && group.tabIds.includes(tabId) ? tabId : group.tabIds.at(-1)
    if (active) {
      activeTabByGroup[group.id] = active
    }
  }
  for (const tab of layout.tabs) {
    const panes = tab.terminal?.panes
    if (panes?.length) {
      const leaf = saved?.focusedLeafByTab[tab.id]
      focusedLeafByTab[tab.id] = panes.find((p) => p.leafId === leaf)?.leafId ?? panes[0].leafId
    }
  }
  return {
    activeGroupId:
      layout.groups.find((group) => group.id === saved?.activeGroupId)?.id ??
      layout.groups[0]?.id ??
      '',
    activeTabByGroup,
    focusedLeafByTab
  }
}

export function dockSelection(
  client: RuntimeRpcClient,
  workspace: Accessor<string>,
  layout: Accessor<PublishedWorkspaceLayout | undefined>,
  saved: Signal<Selection>,
  ready: Accessor<boolean>,
  documents: Documents,
  fail: (error: unknown) => void
) {
  const view = computed(() => {
    const live = layout()
    return live && ready() ? validView(live, saved()[workspace()]) : undefined
  })
  const group = computed(() => view()?.activeGroupId ?? '')
  const selected = (id: string) => view()?.activeTabByGroup[id]
  const focused = (tab: PublishedTab) => view()?.focusedLeafByTab[tab.id]
  const tab = (groupId: string) => layout()?.tabs.find((item) => item.id === selected(groupId))
  function focus(groupId: string, tabId?: string, id = workspace(), leaf?: string) {
    if (!groupId || !id) {
      return
    }
    const previous = saved()[id]
    if (
      previous?.activeGroupId === groupId &&
      (!tabId ||
        (previous.activeTabByGroup[groupId] === tabId &&
          (!leaf || previous.focusedLeafByTab[tabId] === leaf)))
    ) {
      return
    }
    const activeTabByGroup = { ...previous?.activeTabByGroup }
    const focusedLeafByTab = { ...previous?.focusedLeafByTab }
    if (tabId) {
      activeTabByGroup[groupId] = tabId
      if (leaf) {
        focusedLeafByTab[tabId] = leaf
      }
    }
    saved.update((all) => ({
      ...all,
      [id]: { activeGroupId: groupId, activeTabByGroup, focusedLeafByTab }
    }))
  }
  const history = new Map<string, string[]>()
  let cycling: { key: string; order: string[]; at: number; time: number } | undefined
  effect(() => {
    const current = selected(group())
    if (!current) {
      return
    }
    const key = JSON.stringify([workspace(), group()])
    history.set(key, [
      current,
      ...(history.get(key) ?? []).filter((id) => id !== current).slice(0, 99)
    ])
  })
  function cycle(reverse: boolean, byUse: boolean) {
    const ids = layout()?.groups.find((g) => g.id === group())?.tabIds
    const current = selected(group())
    if (!current || !ids || ids.length < 2) {
      return
    }
    const key = JSON.stringify([workspace(), group()])
    const now = Date.now()
    if (
      !byUse ||
      !cycling ||
      cycling.key !== key ||
      now - cycling.time > 950 ||
      cycling.order[cycling.at] !== current ||
      ids.length !== cycling.order.length ||
      ids.some((id) => !cycling?.order.includes(id))
    ) {
      const recent = (history.get(key) ?? []).filter((id) => ids.includes(id))
      const order = byUse ? [...new Set([...recent, ...ids])] : ids
      cycling = { key, order, at: order.indexOf(current), time: now }
    }
    cycling.at = (cycling.at + (reverse ? -1 : 1) + ids.length) % ids.length
    cycling.time = now
    focus(group(), cycling.order[cycling.at])
  }
  let last = ''
  effect(() => {
    const id = workspace()
    const current = view()
    if (!id || !current?.activeGroupId) {
      last = ''
      return
    }
    const dirty = documents.dirty()
    const editorFiles = Object.fromEntries(
      (layout()?.editorFiles ?? [])
        .filter((item) => dirty.has(item.filePath))
        .map((item) => [item.filePath, { isDirty: true }])
    )
    const report = { ...current, editorFiles }
    const key = JSON.stringify([id, report])
    if (key === last) {
      return
    }
    last = key
    void client
      .call('layout.reportView', {
        activeGroupByWorkspace: { [id]: current.activeGroupId },
        viewByWorkspace: { [id]: report }
      })
      .catch(fail)
  })
  return { cycle, focus, group, tab, selected, focused }
}
