import { tr } from '../i18n/language'
import type { MenuItem } from 'nsh/desktop'
import type { Desktop } from '../shell/desktop'
import { tabName } from './PaneCard'
import type { Tab } from './layout'
import { requestDeleteChat } from './guards'
import { requestCloseTab } from './close'
import { openCommands } from '../console/commands'

export function groupMenu(app: Desktop, group: string, tab?: Tab): MenuItem[] {
  const dock = app.dock
  const actions: MenuItem[] = [
    { label: tr('New terminal'), onSelect: () => app.run(dock.newTerminal(group)) },
    {
      label: tr('New empty group right'),
      onSelect: () => app.run(dock.emptyGroup(group, 'right'))
    },
    { label: tr('New empty group down'), onSelect: () => app.run(dock.emptyGroup(group, 'down')) },
    { label: tr('Split group right'), onSelect: () => app.run(dock.newTerminal(group, 'right')) },
    { label: tr('Split group down'), onSelect: () => app.run(dock.newTerminal(group, 'down')) },
    { type: 'separator' },
    { label: tr('Quick Commands…'), onSelect: () => openCommands(app, group) },
    { label: tr('Quick Open…'), onSelect: () => app.open({ kind: 'quick' }) }
  ]
  if (!tab) {
    actions.push({
      label: tr('Close group'),
      onSelect: () => app.command('closeEmptyGroup', { groupId: group })
    })
  }
  if (tab) {
    actions.push(
      { type: 'separator' },
      {
        label: tab.isPinned ? tr('Unpin tab') : tr('Pin tab'),
        onSelect: () => {
          const layout = dock.layout()
          const ids = layout?.groups.find((g) => g.id === group)?.tabIds
          if (!ids?.includes(tab.id)) {
            return
          }
          const index = ids.filter(
            (id) => id !== tab.id && layout?.tabs.find((t) => t.id === id)?.isPinned
          ).length
          app.command('moveTab', {
            tabId: tab.id,
            toGroupId: group,
            index,
            isPinned: !tab.isPinned
          })
        }
      },
      {
        label: tr('Rename tab…'),
        onSelect: () =>
          app.open({
            kind: 'title',
            title: tr('Rename tab'),
            initial: tabName(app, tab),
            save: (text) =>
              dock.command('renameTab', { tabId: tab.id, kind: 'custom', title: text || null })
          })
      },
      {
        label: tr('Move tab to the right'),
        disabled: (dock.layout()?.groups.find((g) => g.id === group)?.tabIds.length ?? 0) < 2,
        onSelect: () =>
          app.command('splitGroup', { tabId: tab.id, besideGroupId: group, direction: 'right' })
      },
      { label: tr('Close tab'), onSelect: () => requestCloseTab(app, tab.id) }
    )
  }
  if (tab?.kind === 'agent-session') {
    actions.push(
      { type: 'separator' },
      { label: tr('Delete chat…'), onSelect: () => requestDeleteChat(app, tab) }
    )
  }
  return actions
}
