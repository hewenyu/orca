/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { View, platform } from 'nsh'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { TerminalTypography } from './TerminalTypography'
import { TerminalThemes } from './TerminalThemes'
import { Menu } from 'nsh/desktop'
import { languages, languageName, isLanguage, tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { railMenu } from '../shell/rail-menu'
import { Action, Label } from '../ui/controls'
import {
  Title,
  Disclosure,
  Group,
  Line,
  Pick,
  Segments,
  LocalToggle,
  Toggle,
  Adjust,
  LocalPick
} from './controls'

function AppThemePick(props: ShellProps & { name: 'appThemeLight' | 'appThemeDark' }) {
  const device = props.app.prefs.device
  return (
    <Pick
      id={`settings-${props.name}`}
      value={device.choice(props.name)}
      choices={[
        { value: 'builtIn', label: 'Built-in' },
        { value: 'terminal', label: 'Match terminal' }
      ]}
      change={(value) => device.choose(props.name, value)}
    />
  )
}

function EditorPick(props: ShellProps & { name: 'editorThemeLight' | 'editorThemeDark' }) {
  const device = props.app.prefs.device
  return (
    <Pick
      id={`settings-${props.name}`}
      value={device.choice(props.name)}
      choices={[
        { value: 'follow', label: 'Same as app theme' },
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' }
      ]}
      change={(value) => device.choose(props.name, value)}
    />
  )
}

function ZoomHint(props: ShellProps) {
  const { app } = props
  const zoomIn = () => app.shortcuts.bindings('zoom.in')[0]
  const zoomOut = () => app.shortcuts.bindings('zoom.out')[0]
  return (
    <If when={zoomIn() || zoomOut()}>
      <View class="flex-row items-center" style={{ gap: 4, flexWrap: 'wrap' }}>
        <If when={zoomIn()}>{(binding) => <ShortcutKeyCombo binding={binding()} />}</If>
        <If when={zoomIn() && zoomOut()}>
          <Label ink="muted-foreground" size={12}>
            /
          </Label>
        </If>
        <If when={zoomOut()}>{(binding) => <ShortcutKeyCombo binding={binding()} />}</If>
        <Label size={12.5} ink="muted-foreground">
          {tr('when not in a terminal pane.')}
        </Label>
      </View>
    </If>
  )
}

export function Appearance(props: ShellProps) {
  const { app } = props
  const p = app.prefs
  return (
    <>
      <Title
        title="Appearance"
        subtitle="Theme, zoom, app and terminal appearance, sidebars, and status bar."
      />
      <Group title="Interface">
        <Line first title="Theme">
          <Segments
            value={p.appearance()}
            id="appearance"
            choices={[
              { value: 'system', label: 'System' },
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' }
            ]}
            change={(value) => {
              if (value === 'light' || value === 'dark' || value === 'system') {
                p.appearance.set(value)
              }
            }}
          />
        </Line>
        <Line title="Light theme">
          <AppThemePick app={app} name="appThemeLight" />
        </Line>
        <Line title="Dark theme">
          <AppThemePick app={app} name="appThemeDark" />
        </Line>
        <Line title="Light editor theme" description="Editor and diff colors in light mode.">
          <EditorPick app={app} name="editorThemeLight" />
        </Line>
        <Line title="Dark editor theme" description="Editor and diff colors in dark mode.">
          <EditorPick app={app} name="editorThemeDark" />
        </Line>
        <Line title="Language">
          <Pick
            id="settings-language"
            value={p.language()}
            choices={languages.map((value) => ({ value, label: languageName(value) }))}
            literal
            change={(value) => {
              if (isLanguage(value)) {
                p.language.set(value)
              }
            }}
          />
        </Line>
        <Line title="UI zoom" hint={<ZoomHint app={app} />}>
          <Adjust app={app} name="zoom" unit="%" step={5} reset={100} />
        </Line>
        <Line title="Interface font">
          <LocalPick app={app} name="uiFont" />
        </Line>
        <Disclosure id="appearance-advanced">
          <If when={platform.os === 'macos'}>
            <LocalToggle app={app} name="showAppName" title="App name in title bar" />
          </If>
          <LocalToggle
            app={app}
            name="reduceVisualEffects"
            title="Reduce visual effects"
            description="Reduce motion and shadows on this device."
          />
        </Disclosure>
      </Group>
      <Group title="Terminal">
        <TerminalTypography app={app} />
        <Line title="Font size">
          <Adjust app={app} name="terminalSize" unit=" px" reset={14} />
        </Line>
        <Line title="Font family">
          <LocalPick app={app} name="terminalFont" />
        </Line>
        <Line title="Line spacing">
          <Adjust app={app} name="terminalLeading" unit=" px" reset={4} />
        </Line>
      </Group>
      <TerminalThemes app={app} />
      <Group title="Window & sidebar">
        <Toggle
          first
          title="App rail"
          id="settings-rail"
          checked={p.rail()}
          onChange={p.rail.set}
        />
        <Line title="Icons">
          <Action
            testID="settings-rail-icons"
            label={tr('Customize rail')}
            onPress={() => app.run(Menu.popup(railMenu(app)))}
          />
        </Line>
      </Group>
      <Group title="Status bar" note="Choose which indicators to show.">
        <LocalToggle
          app={app}
          first
          name="showResources"
          title="Resource manager"
          description="Open Resource Manager for CPU, memory, sessions, daemon controls and disk scans."
        />
        <LocalToggle
          app={app}
          name="showPorts"
          title="Ports"
          description="See workspace ports and external listeners."
        />
        <LocalToggle
          app={app}
          name="showBlame"
          title="Git blame"
          description="See who last changed the current line and when. Click to open the commit."
        />
        <LocalToggle app={app} name="showAwake" title="Keep awake" />
      </Group>
    </>
  )
}
