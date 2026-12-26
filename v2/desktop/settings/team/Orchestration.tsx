/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Scroll, View, signal, computed, token } from 'nsh'
import { tr } from '../../i18n/language'
import type { Project } from '../../shell/catalog'
import type { ShellProps } from '../../shell/desktop'
import { Action, Badge, Label, Tool } from '../../ui/controls'
import { Disclosure, Group, Title, Line, LinkRow, Pick, Segments, HostToggle } from '../controls'
import { globalRoster } from './roster'
import { projectTeam } from './project'
import { Bundled } from '../../skills/Bundled'
import { RosterView } from './RosterView'

function Override(props: ShellProps & { project: Project }) {
  const { app, project } = props
  const team = projectTeam(app, project.path)
  const data = team.data
  const active = team.run
  const changed = () => !!team.live().pendingHotReload
  const disabled = () =>
    team.pending() || team.roster.saving() || !data() || !!data()?.invalid || !!team.error()
  const applied = () => Number(active()?.appliedRevision ?? 0)
  return (
    <View style={{ gap: 22 }}>
      <Group>
        <Line
          title="Current work mode"
          badges={
            <If when={data()}>
              {(view) => (
                <>
                  <Badge
                    filled
                    label={tr(view().override ? 'Project override' : 'Inherits global default')}
                  />
                  <Badge muted label={tr('rev {{revision}}', { revision: team.revision() })} />
                </>
              )}
            </If>
          }
          first
          description="Switch the collaboration cadence for this project without interrupting running frontline workers."
        >
          <Segments
            id="work-mode"
            choices={[
              { value: 'create', label: 'Create Mode' },
              { value: 'dev', label: 'Dev Mode' }
            ]}
            value={String(team.live().mode ?? '')}
            disabled={disabled()}
            change={team.mode}
          />
        </Line>
        <Line
          title="Dev Run & Leader context"
          description="New Leader chats inject the current team responsibilities automatically; copy it here if you need to paste it manually."
          stack
        >
          <View class="flex-row items-center" style={{ gap: 9, flexWrap: 'wrap' }}>
            <Action
              testID="dev-run"
              label={tr(active() ? 'End Run' : 'Start Dev Run')}
              disabled={
                disabled() || team.flight() > 0 || (!active() && team.live().mode !== 'dev')
              }
              primary={!active()}
              onPress={() => (active() ? team.finish() : team.start())}
            />
            <Action
              testID="copy-leader"
              label={tr('Copy Leader Context')}
              disabled={disabled()}
              onPress={() => app.run(team.copy())}
            />
            <Tool
              testID="refresh-team"
              name="RefreshCw"
              label={tr('Refresh status')}
              disabled={team.pending()}
              onPress={() => void team.refresh()}
            />
          </View>
          <If when={!active() && team.live().mode === 'create'}>
            <Label size={12.5} ink="muted-foreground" lines={4}>
              {tr('Switch to Dev Mode to start a Dev Run.')}
            </Label>
          </If>
        </Line>
        <If when={active()}>
          {(run) => (
            <Line
              title="Current Run"
              description={`${tr('rev {{revision}}', { revision: applied() })} · ${tr('Step {{step}}', { step: Number(run().currentStepIndex) + 1 })}`}
            >
              <Label size={13} lines={3}>
                {team.flight()
                  ? tr('Running: {{count}} frontline workers', { count: team.flight() })
                  : tr(
                      run().awaitingDictatorReview
                        ? 'Awaiting Leader review and next dispatch'
                        : 'Ready to dispatch'
                    )}
              </Label>
            </Line>
          )}
        </If>
        <If when={changed()}>
          <View
            testID="team-pending"
            style={{
              borderRadius: 8,
              padding: 12,
              backgroundColor: token('muted'),
              marginBottom: 14,
              gap: 5
            }}
          >
            <Label ink="notice" weight={600} lines={3}>
              {tr('New config pending (rev {{revision}})', { revision: team.revision() })}
            </Label>
            <Label size={13} lines={4}>
              {tr('Running frontline workers are never interrupted.')}
            </Label>
          </View>
        </If>
        <If when={team.error() || data()?.invalid || data()?.issues}>
          <Line
            title="Project configuration"
            icon="TriangleAlert"
            description={team.error() || data()?.invalid || data()?.issues}
          />
        </If>
      </Group>
      <If when={data()}>
        {(view) => (
          <View
            style={{ gap: 21 }}
            testID={view().override ? 'project-override' : 'project-inherited'}
          >
            <Group>
              <Line
                first
                title={view().override ? 'Project override' : 'Inherits global default'}
                description={view().path}
                icon="FolderCog"
              >
                <If
                  when={view().override}
                  else={
                    <Action
                      label={tr('Customize Team for Project')}
                      testID="init-team"
                      disabled={disabled()}
                      onPress={team.initialize}
                    />
                  }
                >
                  <Action
                    label={tr('Restore Global Default')}
                    testID="reset-team"
                    disabled={disabled() || !!active()}
                    onPress={team.reset}
                  />
                </If>
              </Line>
            </Group>
            <If when={team.roster.slots().length}>
              <Each of={[view().override]} key={(v) => String(v)}>
                {(override) => (
                  <RosterView
                    app={app}
                    team={team.roster}
                    projectId={project.id}
                    readonly={!override() || !!view().invalid}
                  />
                )}
              </Each>
            </If>
            <If when={view().override && !!view().config}>
              <Group>
                <Disclosure
                  id="project-config-preview"
                  title="View .sunshine/orchestration.json"
                  description="Read-only config file preview"
                  flush
                >
                  <Scroll
                    style={{
                      maxHeight: 256,
                      marginBottom: 12,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: token('border'),
                      backgroundColor: token('muted')
                    }}
                  >
                    <View style={{ padding: 12 }}>
                      <Label size={12} mono lines={0}>
                        {JSON.stringify(view().config, null, 2)}
                      </Label>
                    </View>
                  </Scroll>
                </Disclosure>
              </Group>
            </If>
          </View>
        )}
      </If>
    </View>
  )
}

function Selection(props: ShellProps & { fixed?: Project }) {
  const { app } = props
  const current = signal(app.catalog.project()?.id ?? '')
  const options = computed(() =>
    props.fixed ? [props.fixed] : app.catalog.projects().filter((item) => !!item.path)
  )
  const target = computed(
    () => props.fixed ?? options().find((p) => p.id === current()) ?? options()[0]
  )
  return (
    <View style={{ gap: 18 }}>
      <Label weight={600} size={17} lines={2}>
        {tr('Project Orchestration & Work Mode')}
      </Label>
      <Label ink="muted-foreground" size={13.5} lines={5}>
        {tr(
          'Create Mode is for brainstorming and tuning team responsibilities; Dev Mode lets the Leader dispatch work and review deliverables in batches. Running frontline workers are never interrupted.'
        )}
      </Label>
      <If when={!props.fixed}>
        <Group>
          <Line
            first
            title="Target project"
            description="Select a local repository or folder to view or override its team config."
          >
            <Pick
              id="team-project"
              literal
              disabled={!target()}
              value={target()?.id ?? tr('Add a local project first')}
              choices={options().map((p) => ({ label: p.displayName, value: p.id }))}
              change={current.set}
            />
          </Line>
        </Group>
      </If>
      <Each of={options().filter((p) => p.id === target()?.id)} key={(p) => `${p.id}:${p.path}`}>
        {(p) => <Override app={app} project={p()} />}
      </Each>
    </View>
  )
}
function Rules(props: ShellProps) {
  const { app } = props
  return (
    <>
      <Bundled app={app} orchestration />
      <Group>
        <LinkRow
          first
          id="orchestration-skill"
          icon="BookOpen"
          title="Manage skills"
          description="Enables agents to hand off context and coordinate work through Sunshine."
          summary={tr('Skills')}
          onPress={() => app.show('skills')}
        />
      </Group>
      <Group title="Advanced">
        <Line
          first
          title="Worker nesting limit"
          description="Locked to 1 in Sunshine (Layer 1 Leader to Layer 2 Frontline Workers). Blocks Sunshine-level Layer 3 workers only; each harness may still run its own internal subagents."
        >
          <Label>1</Label>
        </Line>
        <HostToggle
          app={app}
          name="orchestrationWorkerAutoReleaseEnabled"
          title="Auto-close finished workers"
          description="Close the worker’s terminal or chat 2 minutes after it finishes unless you choose Keep open. More work resets the timer."
        />
        <HostToggle
          app={app}
          name="orchestrationCoordinatorApprovalsEnabled"
          title="Let coordinators approve worker permissions"
          description="Coordinators can approve local worker requests with a reason. You can still allow or deny them. The first answer counts."
        />
      </Group>
    </>
  )
}
export function Orchestration(props: ShellProps & { project?: Project }) {
  const { app } = props
  const team = globalRoster(app)
  return (
    <>
      <If when={!props.project}>
        <Title
          title="Orchestration"
          subtitle="Coordinate multiple coding agents through Sunshine."
        />
      </If>
      <If when={!props.project}>
        <View style={{ gap: 15 }}>
          <View style={{ gap: 4 }}>
            <Label weight={600} size={17} lines={2}>
              {tr('Global Default Team (Leader & Frontline Workers)')}
            </Label>
            <Label ink="muted-foreground" size={13.5} lines={6}>
              {tr(
                'Any project without its own .sunshine/orchestration.json automatically inherits this global default team. Opening a project starts with the Leader as the entry point and injects the frontline worker responsibilities automatically.'
              )}
            </Label>
          </View>
          <If
            when={team.slots().length}
            else={<Label ink="muted-foreground">{tr('Loading…')}</Label>}
          >
            <RosterView app={app} team={team} />
          </If>
        </View>
      </If>
      <Selection app={app} fixed={props.project} />
      <If when={!props.project}>
        <Rules app={app} />
      </If>
    </>
  )
}
