/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, signal, token } from 'nsh'
import { Input, Button } from 'nsh/base'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Action, Label, Tool, Geist } from '../ui/controls'
import { AgentMark } from '../ui/AgentMark'
import { agentNames, type Agent } from '../workspaces/agents'
import { Group, Title, Line, HostToggle, Pick, Segments, Toggle } from './controls'
import { DefaultSurface } from './SurfacePreview'
import { EditValue } from './EditValue'
import { permissions, surfaceKey, localAgents, launchSettings } from './agents'

type Launch = ReturnType<typeof launchSettings>
const modes = [
  { value: 'chat', label: 'Chat' },
  { value: 'terminal', label: 'CLI' }
]

export function LaunchMode(props: ShellProps & { agent: Agent }) {
  const d = props.app.prefs.device
  const key = surfaceKey(props.agent)
  return (
    <Segments
      id={`launch-${props.agent}`}
      value={d.choice(key)}
      choices={[{ value: 'default', label: 'Default' }, ...modes]}
      change={(v) => d.choose(key, v)}
    />
  )
}

function Environment(props: { agent: Agent; launch: Launch }) {
  const { agent, launch } = props
  const name = signal('')
  const add = signal(false)
  async function save(value: string) {
    const key = name().trim()
    if (!/^[a-z_][a-z0-9_]*$/i.test(key)) {
      throw new Error(tr('Enter a valid variable name.'))
    }
    if (launch.variables(agent).includes(key)) {
      throw new Error(tr('A variable with this name already exists.'))
    }
    await launch.mutate({ type: 'environment-set', agent, name: key, value })
    name.set('')
    add.set(false)
  }
  return (
    <>
      <Line title="Environment variables">
        <Action
          label={tr(add() ? 'Cancel' : 'Add')}
          testID={`env-add-${agent}`}
          disabled={launch.busy()}
          onPress={() => {
            name.set('')
            add.update((v) => !v)
          }}
        />
      </Line>
      <Each of={launch.variables(agent)} key={(n) => n}>
        {(key) => (
          <Line title="" label={key()}>
            <Tool
              name="Trash2"
              label={tr('Remove')}
              disabled={launch.busy()}
              onPress={() => launch.remove(agent, key())}
            />
          </Line>
        )}
      </Each>
      <If when={add()}>
        <Line title="New variable" stack>
          <Input
            testID="variable-name"
            placeholder={tr('Name')}
            value={name()}
            onChange={(e) => name.set(e.value)}
            disabled={launch.busy()}
            style={{
              height: 32,
              borderRadius: 8,
              paddingHorizontal: 10,
              borderWidth: 1,
              borderColor: token('border'),
              fontFamily: Geist,
              fontSize: 13,
              color: token('foreground'),
              backgroundColor: token('background'),
              placeholderColor: token('muted-foreground')
            }}
          />
          <EditValue
            id="variable-value"
            value=""
            placeholder={tr('Value')}
            secret
            disabled={launch.busy() || !name().trim()}
            save={save}
          />
        </Line>
      </If>
    </>
  )
}
function AgentRow(props: ShellProps & { agent: Agent; launch: Launch; first: boolean }) {
  const { app, agent, launch } = props
  const expand = signal(false)
  return (
    <>
      <View
        class="flex-row items-center"
        style={{
          gap: 12,
          paddingVertical: 13,
          borderColor: token('border'),
          borderTopWidth: props.first ? 0 : 1
        }}
      >
        <Button
          class="flex-1 flex-row items-center"
          style={{ gap: 12, minWidth: 0 }}
          testID={`agent-edit-${agent}`}
          onPress={() => expand.update((v) => !v)}
        >
          <AgentMark agent={agent} size={21} />
          <View class="flex-1 min-w-0" style={{ gap: 4 }}>
            <Label size={14} weight={500}>
              {agentNames[agent]}
            </Label>
            <Label size={12} ink="muted-foreground" lines={2}>
              {launch.command(agent) ||
                launch.path(agent) ||
                tr(launch.loading() ? 'Checking…' : 'Not installed.')}
            </Label>
          </View>
        </Button>
        <LaunchMode app={app} agent={agent} />
        <Tool
          name={expand() ? 'ChevronDown' : 'ChevronRight'}
          label={tr('Edit')}
          onPress={() => expand.update((v) => !v)}
        />
      </View>
      <If when={expand()}>
        <Toggle
          id={`agent-enabled-${agent}`}
          title="Enabled"
          checked={launch.available(agent)}
          disabled={launch.busy()}
          onChange={(enabled) => launch.update({ type: 'availability', agent, enabled })}
        />
        <Line title="Command" stack>
          <EditValue
            id={`agent-command-${agent}`}
            value={launch.command(agent)}
            placeholder={launch.path(agent) || agentNames[agent]}
            disabled={launch.busy()}
            save={(value) => launch.mutate({ type: 'command', agent, value: value.trim() })}
          />
        </Line>
        <Line title="Extra launch args (optional)" stack>
          <EditValue
            id={`agent-args-${agent}`}
            value={launch.userArgs(agent)}
            disabled={launch.busy()}
            save={(value) => launch.mutate({ type: 'user-arguments', agent, value })}
          />
        </Line>
        <Line title="Permissions" description="Set what agents can do without asking.">
          <Pick
            id={`agent-permission-${agent}`}
            value={launch.permission(agent)}
            disabled={launch.busy()}
            choices={[
              {
                value: 'default',
                label: `${tr('Default')} · ${tr(permissions(agent).find((p) => p.value === launch.fallback())?.label ?? launch.fallback())}`
              },
              { value: 'own', label: 'Agent default' },
              ...permissions(agent)
            ]}
            change={(next) => launch.choose(agent, next)}
          />
        </Line>
        <Environment launch={launch} agent={agent} />
      </If>
    </>
  )
}

export function Agents(props: ShellProps) {
  const { app } = props
  const launch = launchSettings(app)
  return (
    <>
      <Title title="Agents" subtitle="Manage AI agents, set a default, and customize commands." />
      <DefaultSurface app={app} />
      <Group title="New agents">
        <Line
          first
          title="Default agent"
          description="Defaults for new agents on the selected host."
        >
          <Pick
            id="agent-default"
            value={launch.selected()}
            disabled={launch.busy()}
            choices={[
              { value: 'auto', label: 'Auto' },
              { value: 'blank', label: 'Terminal' },
              ...localAgents.map((id) => ({
                value: id,
                label: agentNames[id],
                disabled: !launch.available(id)
              }))
            ]}
            change={(v) => {
              const agent = localAgents.find((id) => v === id) ?? (v === 'blank' ? 'blank' : null)
              launch.update({ type: 'default', agent, setupOnly: false })
            }}
          />
        </Line>
        <HostToggle name="agentStatusHooksEnabled" app={app} title="Agent status hooks" />
      </Group>
      <Group title="Choose per agent">
        <Each of={localAgents} key={(item) => item}>
          {(agent, index) => (
            <AgentRow app={app} agent={agent()} first={index() === 0} launch={launch} />
          )}
        </Each>
        <Line
          title="Installed"
          label={tr('{{count}} detected', {
            count: localAgents.filter((id) => !!launch.path(id)).length
          })}
        >
          <Action
            label={tr('Refresh')}
            testID="agent-refresh"
            disabled={launch.loading()}
            onPress={() => app.run(launch.refresh())}
          />
        </Line>
      </Group>
      <Group title="Advanced">
        <HostToggle
          app={app}
          first
          name="agentSkillSharingEnabled"
          title="Share skills between agents"
        />
        <HostToggle
          app={app}
          name="claudeSubagentNavigationEnabled"
          title="Claude CLI subagent shortcuts"
          description="Open subagents from the sidebar with Sunshine’s Claude CLI plugin."
        />
      </Group>
    </>
  )
}
