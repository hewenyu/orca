/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { cleanup, platform } from 'nsh'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { indexChange } from '../vault/filters'
import { indexStatus } from '../vault/index-status'
import { Action } from '../ui/controls'
import { Group, Title, Line, LinkRow, Toggle, HostToggle } from './controls'

export function Privacy(props: ShellProps) {
  const { app } = props
  const index = indexStatus(app)
  let current = new AbortController()
  function refresh() {
    current.abort()
    current = new AbortController()
    app.run(index.status(current.signal))
  }
  const state = { indexed: index.indexed, refresh }
  refresh()
  const timer = setInterval(refresh, 15000)
  cleanup(() => {
    clearInterval(timer)
    current.abort()
  })
  function vault() {
    app.show('workspaces')
    app.prefs.right.set(true)
    app.prefs.panel.set('vault')
  }
  return (
    <>
      <Title title="Privacy & security" />
      <Group title="Agent Session Search" note="This computer indexes its own agent chats locally.">
        <Toggle
          id="settings-index"
          first
          title="Search inside sessions"
          description="Search agent conversations and actions on this computer."
          checked={index.indexed()}
          disabled={!index.indexSummary()}
          onChange={() => indexChange(app, state)}
        />
        <Line
          title={platform.os === 'linux' ? 'Local Linux' : tr('This computer')}
          icon="HardDrive"
          description={index.indexSummary() || 'Loading…'}
        >
          <Action testID="index-refresh" label={tr('Refresh')} onPress={refresh} />
        </Line>
        <If when={index.indexWarning()}>
          <Line title="Indexing" description={index.indexWarning()} icon="TriangleAlert" />
        </If>
        <LinkRow
          title="Open in the sidebar"
          description="Type what you remember, or ask an agent: “find the session where we fixed the login timeout.”"
          summary={tr('Open')}
          id="index-open"
          onPress={vault}
        />
        <Line
          title="Clear search index"
          description="Your original conversations will stay on disk."
        >
          <Action
            testID="index-clear"
            danger
            label={tr('Clear index')}
            disabled={!index.indexSummary() || index.indexed()}
            onPress={() => indexChange(app, state, true)}
          />
        </Line>
      </Group>
      <Group title="Security">
        <LinkRow
          first
          title="Local desktop connection"
          description="Paired devices"
          id="settings-security"
          icon="ShieldCheck"
          onPress={() => app.open({ kind: 'security' })}
        />
        <LinkRow
          title="Local network"
          id="settings-network"
          icon="Wifi"
          onPress={() => app.route.go('mobile')}
        />
      </Group>
      <Group title="History">
        <HostToggle
          first
          app={app}
          name="deleteOrcaChatsWithWorkspace"
          title="Delete chats with workspace"
        />
        <HostToggle
          app={app}
          name="deleteAgentTranscriptsWithWorkspace"
          title="Delete agent transcripts with workspace"
        />
      </Group>
    </>
  )
}
