import { tr } from '../i18n/language'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { agentNames } from '../workspaces/agents'
import type { History } from './history'
export function indexChange(
  app: Desktop,
  history: Pick<History, 'indexed' | 'refresh'>,
  clear = false
) {
  const enable = !history.indexed()
  const title = clear
    ? 'Clear the search index?'
    : enable
      ? 'Enable full-text search?'
      : 'Disable full-text search?'
  app.open({
    kind: 'confirm',
    title: tr(title),
    danger: clear,
    description: clear
      ? tr('Remove the local search database. Your original conversations will stay on disk.')
      : enable
        ? tr(
            'Sunshine will index user and assistant messages on this computer. The on-disk index covers all projects and excludes tool output. You can disable it and clear the index here.'
          )
        : tr(
            'Stop indexing and searching transcripts on this computer. You can still browse history and filter previews.'
          ),
    action: clear ? tr('Clear index') : enable ? tr('Enable') : tr('Disable'),
    async run() {
      if (clear) {
        const current = await app.client.call('aiVault.searchStatus')
        if (!record(current) || current.enabled !== false) {
          throw new Error(tr('Disable full-text search before clearing the index.'))
        }
        const result = await app.client.call('aiVault.clearSearchIndex', {}, 60000)
        if (!record(result) || result.ok !== true) {
          throw new Error(tr('The search index could not be cleared.'))
        }
      } else {
        const result = await app.client.call('aiVault.setSearchEnabled', { enabled: enable }, 60000)
        if (!record(result) || result.enabled !== enable) {
          throw new Error(tr('The search setting was not saved.'))
        }
      }
      history.refresh()
    }
  })
}
export function filters(app: Desktop, h: History) {
  const entries: MenuItem[] = (['codex', 'claude', 'antigravity'] as const).map((a) => ({
    label: agentNames[a],
    checked: h.agent() === a,
    onSelect: () => h.agent.set(a)
  }))
  const items: MenuItem[] = [
    { label: tr('All agents'), checked: !h.agent(), onSelect: () => h.agent.set(undefined) },
    ...entries,
    { type: 'separator' },
    {
      label: tr('Newest results first'),
      disabled: !h.indexed(),
      checked: h.newest(),
      onSelect: () => h.newest.update((v) => !v)
    },
    { type: 'separator' },
    {
      label: h.indexed() ? tr('Disable full-text search…') : tr('Enable full-text search…'),
      onSelect: () => indexChange(app, h)
    },
    {
      label: tr('Clear search index…'),
      disabled: h.indexed(),
      onSelect: () => indexChange(app, h, true)
    }
  ]
  app.run(Menu.popup(items))
}
