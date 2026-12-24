/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { Scroll, View, computed, token } from 'nsh'
import { Menu } from 'nsh/desktop'
import type { Panel } from '../shell/preferences'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { Label, Tool, type Glyph } from '../ui/controls'
import { RightTitle } from '../shell/Rail'
import { Ports } from '../inspector/Ports'
import { Checks } from '../review/Checks'
import { Source } from '../git/Source'
import { FolderPanel } from '../folders/FolderPanel'
import { Files } from '../explorer/Files'

const names: Record<Panel, string> = {
  files: 'Files',
  agents: 'Agents',
  source: 'Source Control',
  checks: 'Checks',
  vault: 'AI Vault',
  folders: 'Folder Worktrees',
  ports: 'Ports'
}
const icons: Record<Panel, Glyph> = {
  files: 'Files',
  agents: 'LayoutGrid',
  source: 'GitBranch',
  checks: 'ListChecks',
  vault: 'History',
  folders: 'Workflow',
  ports: 'Plug'
}
export function Inspector(props: ShellProps) {
  const app = props.app
  const list = computed<Panel[]>(() =>
    app.catalog.folder()
      ? ['files', 'agents', 'folders', 'checks', 'source']
      : app.git()
        ? ['files', 'agents', 'source', 'checks']
        : ['files', 'agents']
  )
  const current = computed(() =>
    (!app.git() && !app.catalog.folder() && ['source', 'checks'].includes(app.prefs.panel())) ||
    (!app.catalog.folder() && app.prefs.panel() === 'folders')
      ? 'files'
      : app.prefs.panel()
  )
  const others: Panel[] = ['vault', 'ports']
  return (
    <View class="flex-1 bg-panel" testID="inspector">
      <View class="bg-chrome">
        <RightTitle app={app} />
      </View>
      <View
        class="flex-row items-center"
        style={{
          height: 40,
          gap: 8,
          paddingHorizontal: 12,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
        testID="inspector-panels"
        onContextMenu={(e) =>
          app.run(
            Menu.popup(
              others.map((id) => ({ label: names[id], onSelect: () => switchPanel(app, id) })),
              e.pagePosition
            )
          )
        }
      >
        <Each of={list()}>
          {(id) => (
            <Tool
              label={names[id()]}
              testID={`panel-${id()}`}
              name={icons[id()]}
              side={28}
              active={id() === current()}
              onPress={() => switchPanel(app, id())}
            />
          )}
        </Each>
        <If when={others.includes(current())}>
          <Tool
            label={names[current()]}
            name={icons[current()]}
            active
            side={28}
            onPress={() => switchPanel(app, 'files')}
          />
        </If>
      </View>
      <If when={app.catalog.folder() && ['folders', 'checks', 'source'].includes(current())}>
        <FolderPanel app={app} />
      </If>
      <If when={app.git() && current() === 'source'}>
        <Source app={app} />
      </If>
      <If when={current() === 'ports'}>
        <Ports app={app} />
      </If>
      <If when={app.git() && current() === 'checks'}>
        <Checks app={app} />
      </If>
      <If when={['files', 'agents', 'vault'].includes(current())}>
        <If
          when={current() === 'files'}
          else={
            <Scroll class="flex-1" style={{ padding: 10 }}>
              <Label weight={600}>{names[current()]}</Label>
              <If when={current() === 'agents'}>
                <If when={!app.sessions().length}>
                  <Label size={12} ink="muted-foreground">
                    No active agents
                  </Label>
                </If>
                <Each of={app.sessions()}>
                  {(value) => (
                    <Label>{String(value().agentType ?? value().state ?? 'Agent')}</Label>
                  )}
                </Each>
              </If>
            </Scroll>
          }
        >
          <Files app={app} />
        </If>
      </If>
    </View>
  )
}
