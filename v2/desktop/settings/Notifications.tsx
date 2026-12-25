import { effect } from 'nsh'
import { currentWindow } from 'nsh/desktop'
import type { ShellProps } from '../shell/desktop'
import { Action } from '../ui/controls'
import { tr } from '../i18n/language'
import { channels } from './alerts'
import { Group, Title, Toggle, Line, Segments, LocalToggle } from './controls'

export function NotificationsPage(props: ShellProps) {
  const { app } = props
  const d = app.prefs.device
  const { alerts, settings } = app
  const config = () => channels(settings)
  const enabled = () => config().enabled && d.flag('notifications')
  const busy = () => settings.saving('hostNotifications')
  const change = (name: keyof ReturnType<typeof config>, value: boolean) =>
    settings.set('hostNotifications', { [name]: value })
  effect(() => {
    app.run(alerts.refresh())
    return currentWindow().on('focusChange', ({ focused }) => {
      if (focused) {
        app.run(alerts.refresh())
      }
    })
  })
  function desktop(on: boolean) {
    d.enable('notifications', on)
    if (on) {
      app.run(alerts.refresh(true))
    }
  }
  return (
    <>
      <Title
        title="Notifications"
        subtitle="Native desktop notifications for agent activity and terminal events."
      />
      <Group>
        <Toggle
          id="settings-alerts"
          first
          title="Enable notifications"
          description="Native system notifications for background events."
          checked={config().enabled}
          disabled={busy()}
          onChange={(value) => change('enabled', value)}
        />
        <Toggle
          id="settings-task-complete"
          title="Agent task complete"
          description="A coding agent finishes and becomes idle."
          checked={config().agentTaskComplete}
          disabled={busy() || !config().enabled}
          onChange={(value) => change('agentTaskComplete', value)}
        />
        <Toggle
          id="settings-needs-input"
          title="Agent needs input"
          description="A coding agent asks for permission or has a question."
          checked={config().agentNeedsInput}
          disabled={busy() || !config().enabled}
          onChange={(value) => change('agentNeedsInput', value)}
        />
        <Toggle
          id="settings-terminal-bell"
          title="Terminal bell"
          description="A background terminal emits a bell character."
          checked={config().terminalBell}
          disabled={busy() || !config().enabled}
          onChange={(value) => change('terminalBell', value)}
        />
      </Group>
      <Group title="This computer">
        <Toggle
          id="settings-notify-here"
          title="Desktop notifications"
          first
          description={tr(alerts.permission())}
          checked={d.flag('notifications')}
          onChange={desktop}
        />
        <Line title="Notification sound">
          <Segments
            id="notification-sound"
            value={d.flag('silent') ? 'none' : 'system'}
            choices={[
              { value: 'system', label: 'System Default' },
              { value: 'none', label: 'None' }
            ]}
            change={(v) => d.enable('silent', v === 'none')}
          />
        </Line>
        <LocalToggle
          app={app}
          title="Mute while focused"
          name="muteFocused"
          description="Skip notifications when the triggering worktree is already visible."
        />
        <Line title="Test notification">
          <Action
            testID="settings-test-notification"
            disabled={!enabled()}
            label={tr('Send test notification')}
            onPress={() => app.run(alerts.test())}
          />
        </Line>
      </Group>
    </>
  )
}
