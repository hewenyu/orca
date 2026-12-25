import { tr } from '../i18n/language'
import { isOptions, isCommand, isCatalog } from './wire'
import { structuredModelEfforts } from '../../../src/shared/agent-session/options/model-catalog/structured-agent-session-discovered-model'
import { cleanup, computed, signal } from 'nsh'
import type { AgentSessionOptionsResult } from '../../../src/shared/agent-session/options/protocol/agent-session-options-result'
import type { AgentSessionModelCatalogResult } from '../../../src/shared/agent-session/agent-session-model-catalog-wire'
import type { AgentSessionSlashCommand } from '../../../src/shared/agent-session/agent-session-wire'
import type { RuntimeRpcClient } from '../runtime'
import { record } from '../shell/catalog'
import type { Agent } from '../workspaces/agents'
import type { journal } from './journal'

export function selection(
  client: RuntimeRpcClient,
  sessionId: string,
  agent: Agent,
  stream: ReturnType<typeof journal>
) {
  const options = signal<AgentSessionOptionsResult>()
  const catalog = signal<AgentSessionModelCatalogResult>()
  const commands = signal<AgentSessionSlashCommand[]>([])
  const cli = signal<string>()
  const pending = signal(false)
  const loading = signal(false)
  let active = true
  let request = 0
  let probe = 0
  cleanup(() => {
    active = false
  })
  async function refresh() {
    const id = ++request
    const current = await client.call('agentSession.options', {
      sessionId
    })
    if (id === request && active) {
      if (!isOptions(current)) {
        throw new Error(tr('Invalid chat options.'))
      }
      options.set(current)
    }
  }
  async function inspect(relist = false) {
    const id = ++probe
    loading.set(true)
    const current = () => active && probe === id
    const paths = client.call('cli.localAgentPaths').then((value) => {
      if (!current() || !record(value)) {
        return
      }
      const entry = value[agent]
      if (record(entry) && typeof entry.state === 'string') {
        cli.set(entry.state)
      }
    })
    const list = client.call('agentSession.commands', { sessionId }, 60000).then((value) => {
      if (current() && record(value) && Array.isArray(value.commands)) {
        commands.set(value.commands.filter(isCommand))
      }
    })
    // Neither the executable check nor completions needs to wait for the provider's model listing.
    void Promise.allSettled([paths, list])
    try {
      const data = await client.call(
        'agentSession.modelCatalog',
        { sessionId, agent, waitForListing: true, ...(relist ? { relist: true } : {}) },
        60000
      )
      if (current()) {
        if (!isCatalog(data)) {
          throw new Error(tr('Invalid model list.'))
        }
        catalog.set(data)
      }
    } catch (error) {
      if (relist && current()) {
        throw error
      }
    } finally {
      if (active && id === probe) {
        loading.set(false)
      }
    }
  }
  // Peers can change launch choices without revising the last turn.
  let refreshing = false
  const timer = setInterval(() => {
    if (!active || refreshing || pending() || stream.state().status !== 'ready') {
      return
    }
    refreshing = true
    void refresh()
      .catch(() => {})
      .finally(() => {
        refreshing = false
      })
  }, 15000)
  cleanup(() => clearInterval(timer))
  const models = computed(() => {
    const listing = catalog()
    const installed = options()?.models ?? []
    const rows = listing && listing.origin !== 'unknown' ? listing.models : []
    const seen = new Set(rows.map((row) => row.id))
    return [...rows, ...installed.filter((row) => !seen.has(row.id))]
  })
  const model = computed(() => {
    const current = options()?.current
    return (
      models().find((row) => row.id === current?.model) ??
      (!current?.model ? models().find((row) => row.isDefault) : undefined)
    )
  })
  const efforts = computed(() => {
    const selected = model()
    return selected ? structuredModelEfforts(selected) : []
  })
  async function change(key: string, value: string) {
    if (pending()) {
      return
    }
    pending.set(true)
    try {
      await stream.write('agentSession.setOption', { key, value })
      if (active) {
        await refresh()
      }
    } finally {
      pending.set(false)
    }
  }
  return {
    options,
    catalog,
    commands,
    cli,
    pending,
    loading,
    refresh,
    inspect,
    models,
    model,
    efforts,
    change
  }
}
