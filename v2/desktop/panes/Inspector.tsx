/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { Scroll, View, computed, token } from 'nsh'
import { Menu } from 'nsh/desktop'
import type { Panel } from '../shell/preferences'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { Label, Row, Tool, type Glyph } from '../ui/controls'
import { RightTitle } from '../shell/Rail'
import { Source } from '../git/Source'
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
  folders: 'FolderGit2',
  ports: 'Plug'
}
export function Inspector(props: ShellProps) {
  const app = props.app
  const list = computed<Panel[]>(() =>
    app.git() ? ['files', 'agents', 'source', 'checks'] : ['files', 'agents']
  )
  const current = computed(() =>
    !app.git() && ['source', 'checks'].includes(app.prefs.panel()) ? 'files' : app.prefs.panel()
  )
  const others: Panel[] = ['vault', 'folders', 'ports']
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
      <If when={current() === 'source'}>
        <Source app={app} />
      </If>
      <If when={current() !== 'source'}>
        <If
          when={current() === 'files'}
          else={
            <Scroll class="flex-1" style={{ padding: 10 }}>
              <Label weight={600}>{names[current()]}</Label>
              <If when={current() === 'ports'}>
                <Row
                  label="Refresh ports"
                  icon="RefreshCw"
                  onPress={() => app.run(app.loadPorts())}
                />
                <If when={!app.ports().length}>
                  <Label size={12} ink="muted-foreground">
                    No workspace ports
                  </Label>
                </If>
                <Each of={app.ports()}>
                  {(port) => (
                    <Label>{`${String(port().processName ?? 'Process')} · ${String(port().port)}`}</Label>
                  )}
                </Each>
              </If>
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
              <If when={current() === 'folders'}>
                <Each of={app.catalog.worktrees()} key={(w) => w.id}>
                  {(tree) => (
                    <Row
                      label={tree().displayName}
                      icon="Folder"
                      onPress={() => app.select(tree().id)}
                    />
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
