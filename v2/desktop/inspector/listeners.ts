import { tr } from '../i18n/language'
import { cleanup, computed, effect, signal, type Accessor } from 'nsh'
import type { WorkspacePort } from '../../../src/shared/workspace/ports/workspace-ports'
import type { RuntimeRpcClient } from '../runtime'
import { record, errorText } from '../shell/catalog'
import { webAddress } from './external'

export type Port = WorkspacePort
type Owned = Extract<Port, { kind: 'workspace' }>
function listener(value: unknown): value is Port {
  if (
    !record(value) ||
    typeof value.id !== 'string' ||
    typeof value.connectHost !== 'string' ||
    typeof value.bindHost !== 'string' ||
    typeof value.port !== 'number' ||
    !Number.isSafeInteger(value.port) ||
    value.port < 1 ||
    value.port > 65535 ||
    (value.pid !== undefined &&
      (typeof value.pid !== 'number' || !Number.isSafeInteger(value.pid) || value.pid < 1)) ||
    (value.processName !== undefined && typeof value.processName !== 'string') ||
    !['http', 'https', 'unknown'].includes(String(value.protocol))
  ) {
    return false
  }
  return (
    value.kind === 'external' ||
    value.kind === 'container' ||
    (value.kind === 'workspace' &&
      record(value.owner) &&
      typeof value.owner.repoId === 'string' &&
      typeof value.owner.worktreeId === 'string' &&
      typeof value.owner.displayName === 'string')
  )
}
export function portUrl(port: Port) {
  if (
    port.kind === 'workspace' &&
    webAddress(port.advertisedUrl) &&
    /^https?:\/\/[^/?#]+\/?$/i.test(port.advertisedUrl)
  ) {
    return port.advertisedUrl
  }
  const name = port.connectHost
  const host = name.includes(':') ? `[${name}]` : name
  return `${port.protocol === 'https' ? 'https' : 'http'}://${host}:${port.port}`
}

function key(row: Port) {
  return row.kind === 'workspace' ? row.owner.worktreeId : row.kind
}

export function createPorts(client: RuntimeRpcClient, workspace: Accessor<string>) {
  const rows = signal<Port[]>([])
  const error = signal('')
  const loading = signal(false)
  const owned = computed(() => rows().filter((r): r is Owned => r.kind === 'workspace'))
  const others = computed(() => rows().filter((r) => r.kind !== 'workspace'))
  const groups = computed(() => {
    const groups = new Map<string, Owned[]>()
    for (const port of owned()) {
      const id = key(port)
      const group = groups.get(id)
      if (group) {
        group.push(port)
      } else {
        groups.set(id, [port])
      }
    }
    const selected = workspace()
    return Array.from(groups, ([id, ports]) => ({
      id,
      ports,
      name: ports[0].owner.displayName
    })).sort(
      (a, b) =>
        Number(b.id === selected) - Number(a.id === selected) || a.name.localeCompare(b.name)
    )
  })
  let generation = 0
  let controller: AbortController | undefined
  async function scan(id: string, signal?: AbortSignal) {
    const reply = await client.call(
      'workspacePorts.scanHost',
      { worktree: `id:${id}` },
      15000,
      signal
    )
    if (
      !record(reply) ||
      reply.executionHostId !== 'local' ||
      !Array.isArray(reply.ports) ||
      reply.unavailableReason
    ) {
      throw new Error(
        record(reply) && typeof reply.unavailableReason === 'string'
          ? reply.unavailableReason
          : tr('Workspace ports are unavailable.')
      )
    }
    return reply.ports.filter(listener).sort((a, b) => a.port - b.port)
  }
  async function refresh() {
    const id = workspace()
    const request = ++generation
    controller?.abort()
    error.set('')
    loading.set(!!id)
    if (!id) {
      rows.set([])
      return
    }
    controller = new AbortController()
    try {
      const next = await scan(id, controller.signal)
      if (request === generation && id === workspace()) {
        rows.set(next)
      }
    } catch (reason) {
      if (request === generation) {
        error.set(errorText(reason))
        rows.set([])
      }
    } finally {
      if (request === generation) {
        loading.set(false)
      }
    }
  }
  effect(() => {
    rows.set([])
    void refresh()
    const tick = setInterval(() => {
      if (!loading()) {
        void refresh()
      }
    }, 30000)
    return () => clearInterval(tick)
  })
  cleanup(() => {
    generation++
    controller?.abort()
  })
  async function stop(port: Port) {
    if (port.kind !== 'workspace' || !port.pid) {
      throw new Error(tr('Only a workspace process can be stopped.'))
    }
    const id = port.owner.worktreeId
    const latest = await scan(id)
    if (
      !latest.some(
        (r) =>
          r.kind === 'workspace' &&
          r.owner.worktreeId === id &&
          r.id === port.id &&
          r.pid === port.pid &&
          r.port === port.port &&
          r.bindHost === port.bindHost
      )
    ) {
      throw new Error(tr('This listener changed. Refresh ports before stopping a process.'))
    }
    const result = await client.call('workspacePorts.killHost', {
      worktree: `id:${id}`,
      executionHostId: 'local',
      pid: port.pid,
      port: port.port
    })
    if (!record(result) || result.ok !== true) {
      throw new Error(
        record(result) && typeof result.reason === 'string'
          ? result.reason
          : tr('Could not stop the process.')
      )
    }
    await refresh()
  }
  return { rows, owned, others, groups, loading, error, refresh, stop }
}
