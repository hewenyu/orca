/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { tr } from '../i18n/language'
import { View, computed, token } from 'nsh'
import { Menu } from 'nsh/desktop'
import type { ActionId } from '../shortcuts/registry'
import type { Panel } from '../shell/preferences'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { Vault } from '../vault/Vault'
import { Tool, Label, type Glyph } from '../ui/controls'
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
const shortcuts: Partial<Record<Panel, ActionId>> = {
  files: 'sidebar.explorer.toggle',
  source: 'sidebar.sourceControl.toggle',
  checks: 'sidebar.checks.toggle',
  ports: 'sidebar.ports.toggle'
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
  const binding = (panel: Panel) => {
    const command = shortcuts[panel]
    return command && app.shortcuts.bindings(command)[0]
  }
  const more = (position?: { x: number; y: number }) =>
    app.run(
      Menu.popup(
        others.map((id) => ({
          label: tr(names[id]),
          checked: current() === id,
          onSelect: () => switchPanel(app, id)
        })),
        position
      )
    )
  return (
    <View class="flex-1 bg-panel" testID="inspector">
      <View
        class="flex-row items-center bg-chrome"
        style={{
          height: 36,
          gap: 2,
          paddingLeft: 8,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
        testID="inspector-panels"
        onContextMenu={(e) => more(e.pagePosition)}
      >
        <Each of={list()}>
          {(id) => (
            <Tool
              label={tr(names[id()])}
              binding={binding(id())}
              testID={`panel-${id()}`}
              name={icons[id()]}
              side={28}
              active={id() === current()}
              onPress={() => switchPanel(app, id())}
            />
          )}
        </Each>
        <Tool
          testID="inspector-more"
          name={others.includes(current()) ? icons[current()] : 'Ellipsis'}
          label={tr('More panels')}
          active={others.includes(current())}
          side={28}
          onPress={() => more()}
        />
        <View class="flex-1" />
        <RightTitle app={app} />
      </View>
      <If
        when={app.workspace() || others.includes(current())}
        else={
          <View testID="inspector-empty" class="flex-1 justify-center items-center px-4">
            <Label ink="muted-foreground" lines={3} size={12}>
              {tr('Select a workspace to browse files')}
            </Label>
          </View>
        }
      >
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
        <If when={current() === 'agents' || current() === 'vault'}>
          <Vault app={app} />
        </If>
        <If when={current() === 'files'}>
          <Files app={app} />
        </If>
      </If>
    </View>
  )
}
