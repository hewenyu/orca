/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, View, Text } from 'nsh'
import type { ShellProps } from '../shell/desktop'
import { terminalNames, terminalSelection, terminalColors } from '../console/terminal-colors'
import { Group, HostToggle, Line, Pick, Segments, LocalToggle, Adjust } from './controls'

const choices = terminalNames.map((name) => ({ value: name, label: name }))
function ThemeRow(props: ShellProps & { light: boolean }) {
  const { app, light } = props
  const key = light ? 'terminalThemeLight' : 'terminalThemeDark'
  const selected = computed(() => terminalSelection(app.settings.text(key), light))
  const theme = computed(() => terminalColors(selected(), undefined, true))
  return (
    <Line title={light ? 'Light theme' : 'Dark theme'} stack>
      <View class="flex-row items-center" style={{ gap: 10, flexWrap: 'wrap' }}>
        <Pick
          literal
          id={`terminal-${light ? 'light' : 'dark'}`}
          choices={choices}
          value={selected()}
          disabled={app.settings.saving(key)}
          change={(v) => app.settings.set(key, v)}
        />
        <View
          class="flex-row items-center flex-1"
          style={{
            minWidth: 130,
            gap: 5,
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 8,
            backgroundColor: theme().background
          }}
        >
          <Text style={{ fontSize: 12, fontFamily: 'Monospace', color: theme().foreground }}>
            ❯ git status
          </Text>
          <View style={{ width: 6, height: 13, backgroundColor: theme().cursor }} />
        </View>
      </View>
    </Line>
  )
}

export function TerminalThemes(props: ShellProps) {
  const { app } = props
  return (
    <Group title="Terminal themes">
      <HostToggle
        app={app}
        first
        name="terminalUseSeparateLightTheme"
        title="Use a separate light theme"
      />
      <ThemeRow app={app} light={false} />
      <If when={app.settings.checked('terminalUseSeparateLightTheme', true)}>
        <ThemeRow app={app} light />
      </If>
    </Group>
  )
}

export function TerminalContrast(props: ShellProps) {
  const { app } = props
  const d = app.prefs.device
  return (
    <>
      <Line
        first
        title="Color contrast"
        description="Balances readability with your terminal theme. Recommended."
      >
        <Segments
          id="terminal-contrast"
          value={d.choice('terminalContrast')}
          choices={[
            { value: 'auto', label: 'Automatic' },
            { value: 'off', label: 'Off' },
            { value: 'custom', label: 'Custom' }
          ]}
          change={(v) => d.choose('terminalContrast', v)}
        />
      </Line>
      <If when={d.choice('terminalContrast') === 'custom'}>
        <Line title="Minimum contrast ratio">
          <Adjust app={app} name="terminalMinimum" divisor={10} step={5} reset={45} />
        </Line>
      </If>
      <LocalToggle
        app={app}
        name="boldBright"
        title="Bold text in bright colors"
        description="Use brighter versions of the eight base ANSI colors for bold text."
      />
    </>
  )
}
