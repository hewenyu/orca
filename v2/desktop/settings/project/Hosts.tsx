/* oxlint-disable react/jsx-no-undef -- NSH supplies Each and If. */
import { View } from 'nsh'
import { tr } from '../../i18n/language'
import { Action, Label } from '../../ui/controls'
import { Group, Line } from '../controls'
import { EditValue } from '../EditValue'
import type { ProjectProps } from './state'

export function Hosts(props: ProjectProps) {
  const { state: s } = props
  const local = () => s.setups().filter((row) => row.hostId === 'local')
  return (
    <Group title="Local checkouts">
      <If when={!local().length}>
        <Line title="No local checkout" first />
      </If>
      <Each of={local()} key={(row) => row.id}>
        {(row, index) => (
          <>
            <Line
              title="This computer"
              description={row().path}
              first={index() === 0}
              icon="Monitor"
            >
              <Label weight={500}>
                {tr(row().setupState === 'ready' ? 'Ready' : row().setupState)}
              </Label>
            </Line>
            <If when={row().kind === 'git'}>
              <Line title="Git username" description="Read from the local Git configuration.">
                <Label ink="muted-foreground">
                  {s.repo().gitUsername || row().gitUsername || tr('Not configured')}
                </Label>
              </Line>
            </If>
            <Line
              title="Worktree location"
              description="Relative paths resolve from this project root."
              stack
            >
              <EditValue
                value={row().worktreeBasePath ?? ''}
                id={`setup-path-${index()}`}
                disabled={s.pending()}
                save={(path) =>
                  s.write(() =>
                    s.client.call('projectHostSetup.update', {
                      setupId: row().id,
                      hostId: 'local',
                      updates: { worktreeBasePath: path.trim() }
                    })
                  )
                }
              />
            </Line>
            <Line title="Open in file manager">
              <Action
                label={tr('Open')}
                onPress={() =>
                  s.app.run(s.client.call('shell.openInFileManager', { path: row().path }))
                }
              />
            </Line>
          </>
        )}
      </Each>
    </Group>
  )
}

export function AgentTrust(props: ProjectProps) {
  const { state: s } = props
  const trusted = () => s.repo().agentWorkspaceTrust === 'pre-trust'
  const trust = () =>
    s.confirm(
      'Trust project?',
      tr('Agents can load project settings and hooks without asking again.'),
      'Trust project',
      () => s.changeRepo({ agentWorkspaceTrust: 'pre-trust' })
    )
  return (
    <Group title="Agent trust">
      <Line
        first
        title="Agent folder trust"
        description="Whether agents Sunshine starts in this project's workspaces skip their folder trust prompt and load settings and hooks right away."
        stack
      >
        <View class="flex-row" style={{ gap: 8 }}>
          <Action
            testID="project-trust"
            label={tr('Trust project')}
            primary={trusted()}
            disabled={s.pending() || trusted()}
            onPress={trust}
          />
          <Action
            testID="agent-asks"
            label={tr('Let agents ask')}
            primary={!trusted()}
            disabled={s.pending()}
            onPress={() => s.submit(s.changeRepo({ agentWorkspaceTrust: 'agent-asks' }))}
          />
        </View>
      </Line>
    </Group>
  )
}
