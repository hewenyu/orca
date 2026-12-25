import { signal } from 'nsh'
import { agentChatPermissionModes } from '../../../src/shared/agent-launch/permissions/agent-chat-permission-support'
import { agentChatPermissionModeCopy } from '../../../src/shared/agent-session/options/permissions/structured-agent-session-permission-option'
import {
  isSupportedPersonalTuiAgent,
  PERSONAL_SUPPORTED_TUI_AGENTS
} from '../../../src/shared/personal/phase1-surface-policy'
import type { AgentLaunchSettingsMutation } from '../../../src/shared/agent-launch/choices/agent-launch-settings'
import type { Desktop } from '../shell/desktop'
import { agentNames, type Agent } from '../workspaces/agents'
import { record } from '../shell/records'
import { tr } from '../i18n/language'

type Data = Record<string, unknown>
export const localAgents = PERSONAL_SUPPORTED_TUI_AGENTS
export function disabled(app: Desktop, agent: Agent) {
  const ids = app.settings.value('disabledTuiAgents')
  return Array.isArray(ids) && ids.includes(agent)
}
export function defaultAgent(app: Desktop) {
  const value = app.settings.value('defaultTuiAgent')
  return isSupportedPersonalTuiAgent(value) && !disabled(app, value) ? value : undefined
}
export function surfaceKey(agent: Agent) {
  return `surface-${agent}` as const
}
export function chatLaunch(app: Desktop, agent: Agent) {
  const local = app.prefs.device.choice(surfaceKey(agent))
  return (local === 'default' ? app.settings.text('agentDefaultSurface') : local) === 'chat'
}
export function permissionKey(agent: Agent) {
  return `permission-${agent}` as const
}
export function chatMode(app: Desktop, agent: Agent) {
  const intent = app.prefs.device.choice(permissionKey(agent))
  return agentChatPermissionModes(agent)?.modes.find((mode) => mode === intent) ?? 'ask'
}
function value(source: unknown, key: string) {
  return record(source) ? source[key] : undefined
}
function text(source: unknown, key: string) {
  const data = value(source, key)
  return typeof data === 'string' ? data : ''
}
export function permissions(agent: Agent) {
  return (agentChatPermissionModes(agent)?.modes ?? []).map((mode) => ({
    value: mode,
    ...agentChatPermissionModeCopy(agent, mode)
  }))
}
export function chooseChatPermission(app: Desktop, agent: Agent, next: string) {
  const choice = permissions(agent).find((row) => row.value === next)
  if (!choice || choice.value === chatMode(app, agent)) {
    return
  }
  const save = () => app.prefs.device.choose(permissionKey(agent), choice.value)
  if (next === 'ask') {
    save()
  } else {
    app.open({
      kind: 'confirm',
      title: `${agentNames[agent]} · ${tr(choice.label)}`,
      description: tr(choice.description),
      action: tr('Save'),
      async run() {
        save()
      }
    })
  }
}

export function launchSettings(app: Desktop) {
  const paths = signal<Data>({})
  const config = signal<Data>({})
  const loading = signal(false)
  const ready = signal(false)
  function receive(result: unknown) {
    if (!record(result) || !record(result.settings)) {
      throw new Error(tr('Agent settings are unavailable.'))
    }
    config.set(result.settings)
    ready.set(true)
  }
  async function refresh() {
    if (loading()) {
      return
    }
    loading.set(true)
    try {
      const [list, settings] = await Promise.all([
        app.client.call('cli.localAgentPaths'),
        app.client.call('settings.getAgentLaunch')
      ])
      paths.set(record(list) ? list : {})
      receive(settings)
    } finally {
      loading.set(false)
    }
  }
  app.run(refresh())
  async function mutate(mutation: AgentLaunchSettingsMutation) {
    if (!ready() || loading()) {
      throw new Error(tr('Wait for the current settings change to finish.'))
    }
    loading.set(true)
    try {
      receive(await app.client.call('settings.mutateAgentLaunch', mutation))
    } finally {
      loading.set(false)
    }
  }
  const busy = () => loading() || !ready()
  const update = (mutation: AgentLaunchSettingsMutation) => app.run(mutate(mutation))
  function path(agent: Agent) {
    const row = paths()[agent]
    return text(row, 'executablePath')
  }
  function available(agent: Agent) {
    const ids = config().disabledTuiAgents
    return !Array.isArray(ids) || !ids.includes(agent)
  }
  function userArgs(agent: Agent) {
    const data = config()
    return text(
      value(data.agentChoices, 'userArgs') ??
        value(data.agentPermission, 'userArgs') ??
        data.agentDefaultArgs,
      agent
    )
  }
  function variables(agent: Agent) {
    const list = value(config().environmentNames, agent)
    return Array.isArray(list)
      ? list.filter((item): item is string => typeof item === 'string')
      : []
  }
  function remove(agent: Agent, name: string) {
    app.open({
      kind: 'confirm',
      title: tr('Remove environment variable?'),
      description: `${agentNames[agent]} · ${name}`,
      action: tr('Remove'),
      run: () => mutate({ type: 'environment-remove', agent, name })
    })
  }
  function permission(agent: Agent) {
    return text(value(config().agentPermission, 'overrides'), agent) || 'default'
  }
  function choose(agent: Agent, next: string) {
    const choice = permissions(agent).find((row) => row.value === next)
    if ((!choice && next !== 'default' && next !== 'own') || next === permission(agent)) {
      return
    }
    const selected = choice?.value ?? (next === 'own' ? 'own' : 'default')
    const run = () => mutate({ type: 'permission', agent, choice: selected })
    if (next === 'ask') {
      app.run(run())
    } else {
      app.open({
        kind: 'confirm',
        title: `${agentNames[agent]} · ${tr('Permissions')}`,
        description: tr(
          choice?.description ?? 'This changes the permissions used by new agent terminals.'
        ),
        action: tr('Save'),
        run
      })
    }
  }
  return {
    paths,
    config,
    busy,
    loading,
    refresh,
    mutate,
    update,
    path,
    available,
    permission,
    choose,
    userArgs,
    variables,
    remove,
    command: (agent: Agent) => text(config().agentCmdOverrides, agent),
    fallback: () => text(config().agentPermission, 'default'),
    selected: () =>
      typeof config().defaultTuiAgent === 'string' ? String(config().defaultTuiAgent) : 'auto'
  }
}
