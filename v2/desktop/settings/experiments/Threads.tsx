/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, computed, signal } from 'nsh'
import { label } from '../../shell/catalog'
import type { ShellProps } from '../../shell/desktop'
import { Label, Row } from '../../ui/controls'
import { tr } from '../../i18n/language'

export function Threads(props: ShellProps) {
  const { app } = props
  const hidden = signal(false)
  const rows = computed(() => {
    const agents = new Map(app.sessions().map((row) => [row.paneKey, row]))
    return app.catalog
      .worktrees()
      .filter((tree) => !tree.isArchived)
      .flatMap((tree) => {
        const layout = app.dock.layoutFor(tree.id)
        if (!layout) {
          return []
        }
        return layout.tabs.flatMap((tab) => {
          const group = layout.groups.find((g) => g.tabIds.includes(tab.id))
          const agent = tab.terminal?.panes
            .map((p) => agents.get(`${tab.id}:${p.leafId}`))
            .find((row) => row?.agentType)
          if (!group || (tab.kind !== 'agent-session' && !agent && tab.viewMode !== 'chat')) {
            return []
          }
          const title =
            tab.customTitle ||
            tab.generatedTitle ||
            String(agent?.prompt || tab.agentSessionAgent || agent?.agentType || tr('Chat'))
          return [
            {
              tree,
              tab,
              group,
              title,
              at: typeof agent?.receivedAt === 'number' ? agent.receivedAt : tab.createdAt
            }
          ]
        })
      })
      .sort((a, b) => b.at - a.at)
  })
  return (
    <View testID="threads">
      <Row
        label={tr('Threads')}
        icon={hidden() ? 'ChevronRight' : 'ChevronDown'}
        shortcut={String(rows().length)}
        onPress={() => hidden.update((v) => !v)}
      />
      <If when={!hidden()}>
        <If when={!rows().length}>
          <View style={{ paddingLeft: 14, paddingBottom: 9 }}>
            <Label ink="subtle">{tr('No conversations yet')}</Label>
          </View>
        </If>
        <Each of={rows()} key={(item) => item.tab.id}>
          {(item, index) => (
            <Row
              testID={`thread-${index()}`}
              icon="MessageSquare"
              label={item().title}
              shortcut={label(item().tree)}
              active={
                app.workspace() === item().tree.id &&
                app.dock.selected(item().group.id) === item().tab.id
              }
              onPress={() => {
                const { tree, tab, group } = item()
                app.dock.focus(group.id, tab.id, tree.id)
                app.select(tree.id)
              }}
            />
          )}
        </Each>
      </If>
    </View>
  )
}
