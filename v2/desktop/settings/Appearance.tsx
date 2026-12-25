import { TerminalThemes } from './TerminalThemes'
import { Menu } from 'nsh/desktop'
import { languages, languageName, isLanguage, tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { railMenu } from '../shell/rail-menu'
import { Action } from '../ui/controls'
import {
  Title,
  Group,
  Line,
  Pick,
  Segments,
  LocalToggle,
  Toggle,
  Adjust,
  LocalPick
} from './controls'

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
        <Line title="UI zoom">
          <Adjust app={app} name="zoom" unit="%" step={5} reset={100} />
        </Line>
        <Line title="Interface font">
          <LocalPick app={app} name="uiFont" />
        </Line>
      </Group>
      <Group title="Terminal">
        <Line first title="Font size">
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
