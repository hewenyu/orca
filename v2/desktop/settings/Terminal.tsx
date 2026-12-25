/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View } from 'nsh'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Action } from '../ui/controls'
import { Group, Title, Line, LinkRow, Pick, Adjust, HostToggle, LocalPick } from './controls'
import { EditValue } from './EditValue'
import { TerminalContrast, TerminalThemes } from './TerminalThemes'
import { TerminalShell } from './TerminalShell'
import { sessions } from './sessions'

export function TerminalPage(props: ShellProps) {
  const { app } = props
  const manager = sessions(app)
  const current = () => app.prefs.device.size('scrollback', app.scrollback())
  function commands() {
    app.open({
      kind: 'commands',
      target: { manage: true, group: app.dock.group(), workspace: app.workspace() }
    })
  }
  return (
    <>
      <Title title="Terminal" subtitle="Shells, renderer, sessions, and terminal behavior." />
      <TerminalShell app={app} />
      <Group title="Rendering">
        <TerminalContrast app={app} />
        <Line title="Font family">
          <LocalPick app={app} name="terminalFont" />
        </Line>
        <Line title="Font size">
          <Adjust app={app} name="terminalSize" unit=" px" />
        </Line>
        <Line title="Pane divider thickness">
          <Adjust app={app} name="dividerWidth" unit=" px" reset={3} />
        </Line>
        <Line title="Line spacing">
          <Adjust app={app} name="terminalLeading" unit=" px" />
        </Line>
      </Group>
      <TerminalThemes app={app} />
      <Group title="Quick commands">
        <LinkRow
          first
          id="settings-quick-commands"
          icon="Zap"
          title="Quick commands"
          description="Saved terminal commands, scoped globally or per project."
          summary={tr('Manage')}
          onPress={commands}
        />
      </Group>
      <Group title="Manage sessions">
        <Line
          first
          title={`${tr('Sessions')} (${manager.rows().length})`}
          description={manager.error() || manager.health()}
        >
          <Action
            testID="sessions-refresh"
            disabled={manager.pending()}
            label={tr('Refresh')}
            onPress={() => void manager.refresh()}
          />
        </Line>
        <Each of={manager.rows()} key={(item) => item.incarnationId}>
          {(row, index) => (
            <Line
              title=""
              label={manager.title(row())}
              icon="SquareTerminal"
              description={manager.identity(row())}
            >
              <View class="flex-row items-center" style={{ gap: 7 }}>
                <Action
                  testID={`session-focus-${index()}`}
                  disabled={!row().tabId || row().orphaned === true}
                  label={tr('Open')}
                  onPress={() => manager.focus(row())}
                />
                <Action
                  testID={`session-stop-${index()}`}
                  disabled={row().executionHostId !== 'local'}
                  label={tr('Stop')}
                  danger
                  onPress={() => manager.stop(row())}
                />
              </View>
            </Line>
          )}
        </Each>
      </Group>
      <Group title="Advanced">
        <Line
          first
          title="Scrollback rows"
          description="Retained desktop terminal rows for new and open panes."
        >
          <Pick
            id="settings-scrollback"
            value={String(current())}
            choices={[...new Set([1000, 5000, 10000, 25000, 50000, 100000, current()])].map(
              (n) => ({ value: String(n), label: String(n) })
            )}
            change={(val) => app.prefs.device.adjust('scrollback', Number(val))}
          />
        </Line>
        <Line
          title="Maximum running terminals"
          stack
          description={`${tr('Limits your running terminals across projects on this host.')} ${tr('System PTY limit')} · ${String(manager.limits().systemPtyLimit ?? '—')}`}
        >
          <EditValue
            id="settings-max-pty"
            disabled={!manager.limits().editable || manager.pending()}
            value={String(manager.limits().maxTerminals ?? '')}
            save={manager.saveLimit}
          />
        </Line>
        <HostToggle
          app={app}
          name="terminalScopeHistoryByWorktree"
          title="Save shell history by workspace"
          description="Applies to new Bash, zsh and fish sessions on macOS, Linux and WSL. Turn off for normal shell history."
        />
      </Group>
    </>
  )
}
