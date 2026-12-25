/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import type { ShellProps } from '../../shell/desktop'
import { Group, Line, LocalToggle, Title, Toggle } from '../controls'
import { EditValue } from '../EditValue'
import { experiments } from './idle'
import { Helpers } from './Helpers'
import { tr } from '../../i18n/language'

export function Experimental(props: ShellProps) {
  const { app } = props
  const { settings, prefs } = app
  const pending = () => settings.saving('desktopExperiments')
  const update = (patch: Record<string, boolean | number>) =>
    settings.save({ desktopExperiments: patch })
  async function minutes(value: string) {
    const idleMinutes = Number(value)
    if (!Number.isInteger(idleMinutes) || idleMinutes < 1 || idleMinutes > 1440) {
      throw new Error(tr('Enter a number from 1 to 1440.'))
    }
    await update({ idleMinutes })
  }
  return (
    <>
      <Title
        title="Experimental"
        subtitle="New features that are still taking shape. Give them a try."
      />
      <Group>
        <LocalToggle
          app={app}
          name="pet"
          first
          title="Pet"
          description="Show a pet in the bottom right. Use the status bar pet menu to change it, upload an image or hide it."
        />
        <Toggle
          title="Put idle agents to sleep"
          id="settings-agentHibernation"
          description="Stop idle background agent terminals after a delay. Reopen to resume supported sessions. Agents started by Sunshine keep their launch options. Others may use current defaults. Experimental."
          disabled={pending()}
          checked={experiments(settings).agentHibernation}
          onChange={(agentHibernation) => app.run(update({ agentHibernation }))}
        />
        <If when={experiments(settings).agentHibernation}>
          <Line
            title="Sleep after"
            description="Idle time after a background agent finishes."
            stack
          >
            <EditValue
              id="settings-idleMinutes"
              disabled={pending()}
              value={String(experiments(settings).idleMinutes)}
              save={minutes}
              placeholder={tr('Minutes')}
            />
          </Line>
        </If>
        <Toggle
          title="Shared Codex servers"
          id="settings-sharedCodex"
          description="New local chats start faster and use less memory. If the process crashes, all shared chats reconnect. Remote and WSL chats keep separate processes."
          checked={experiments(settings).sharedCodex}
          disabled={pending()}
          onChange={(sharedCodex) => app.run(update({ sharedCodex }))}
        />
        <LocalToggle
          app={app}
          name="threads"
          title="Threads view"
          description="Show agent conversations across workspaces in the sidebar."
        />
        <Toggle
          id="settings-appRail"
          title="App rail"
          description="Adds an icon bar to the left of the workspace list. Workspaces, Settings, and Help move onto it, and it stays visible when the list is collapsed."
          checked={prefs.rail()}
          onChange={(v) => prefs.rail.set(v)}
        />
        <Toggle
          id="settings-activityCenter"
          title="Activity Center"
          description="Adds an Activity inbox to the app rail for agents waiting on you and unread completions. Requires App rail."
          checked={prefs.rail() && prefs.device.flag('activityCenter')}
          disabled={!prefs.rail()}
          onChange={(v) => {
            prefs.device.enable('activityCenter', v)
            if (v && !prefs.pins().includes('activity')) {
              prefs.pins.update((ids) => [...ids, 'activity'])
            }
          }}
        />
        <Helpers app={app} />
      </Group>
    </>
  )
}
