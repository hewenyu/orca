import { buffers } from '../buffers'
import { batch, signal } from 'nsh'
import { folderCatalog } from '../../desktop/folders/catalog'
import { isWorkspace, isProject, label, record, type Workspace } from '../../desktop/shell/catalog'
import type { RuntimeRpcClient } from '../../desktop/runtime'
import { connectPhone, PairingDenied } from './handshake'
import { identity, type Host } from './pairing'
import { destination } from './address'

export type Place = { tree: Workspace; project: string; title: string; folder: boolean }

async function list(client: RuntimeRpcClient) {
  const [repos, trees, folders] = await Promise.all([
    client.call('repo.list'),
    client.call('worktree.list'),
    folderCatalog(client)
  ])
  if (
    !record(repos) ||
    !Array.isArray(repos.repos) ||
    !record(trees) ||
    !Array.isArray(trees.worktrees)
  ) {
    throw new Error('Invalid workspace list.')
  }
  const projects = new Map(
    [...repos.repos.filter(isProject), ...folders.projects].map((project) => [project.id, project])
  )
  const places: Place[] = []
  for (const tree of [
    ...trees.worktrees.filter(isWorkspace),
    ...folders.trees.filter(isWorkspace)
  ]) {
    const project = projects.get(tree.repoId)
    if (tree.isArchived || project?.hiddenAt) {
      continue
    }
    places.push({
      tree,
      title: label(tree),
      project: project?.displayName ?? '',
      folder: project?.kind === 'folder'
    })
  }
  return places.sort(
    (a, b) =>
      Number(b.tree.isPinned) - Number(a.tree.isPinned) ||
      b.tree.lastActivityAt - a.tree.lastActivityAt
  )
}

type State = 'connecting' | 'connected' | 'offline' | 'denied' | 'paused'
type Info = Awaited<ReturnType<typeof identity>>

export function session(host: Host, initial?: RuntimeRpcClient, saved = buffers()) {
  const state = signal<State>('connecting')
  const info = signal<Info>()
  const connection = signal<RuntimeRpcClient>()
  const places = signal<Place[]>([])
  const updated = signal(0)
  const warning = signal('')
  const refreshing = signal(false)
  let generation = 0
  let attempts = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: RuntimeRpcClient | undefined

  function stop() {
    generation++
    clearTimeout(timer)
    const last = active
    active = undefined
    batch(() => {
      connection.set(undefined)
      refreshing.set(false)
    })
    if (last) {
      last.onDisconnect = undefined
      last.close()
    }
  }

  function lost(epoch: number, error: unknown) {
    if (epoch !== generation) {
      return
    }
    stop()
    if (error instanceof PairingDenied) {
      places.set([])
      state.set('denied')
      return
    }
    state.set('offline')
    timer = setTimeout(retry, Math.min(30000, 1000 * 2 ** attempts++))
  }

  async function refresh() {
    const client = connection()
    if (!client || refreshing()) {
      return
    }
    refreshing.set(true)
    const epoch = generation
    try {
      const data = await list(client)
      if (epoch === generation) {
        batch(() => {
          places.set(data)
          warning.set('')
          updated.set(Date.now())
        })
      }
    } catch {
      if (epoch === generation) {
        warning.set('Could not refresh workspaces.')
      }
    } finally {
      if (epoch === generation) {
        refreshing.set(false)
      }
    }
  }
  async function pulse(client: RuntimeRpcClient, epoch: number) {
    if (epoch !== generation) {
      return
    }
    try {
      const status = await client.call('status.get', { probe: true }, 10000)
      if (!record(status) || status.runtimeId !== info()?.runtimeId) {
        throw new Error('Desktop restarted.')
      }
      if (epoch === generation) {
        void refresh()
        schedule(client, epoch)
      }
    } catch (error) {
      lost(epoch, error)
    }
  }
  function schedule(client: RuntimeRpcClient, epoch: number) {
    timer = setTimeout(() => void pulse(client, epoch), 20000)
  }

  async function start(ready?: RuntimeRpcClient) {
    stop()
    const epoch = generation
    state.set('connecting')
    try {
      const client = ready ?? (await connectPhone(host))
      if (epoch !== generation) {
        client.close()
        return
      }
      active = client
      client.onDisconnect = (error) => lost(epoch, error)
      const status = await identity(client)
      if (epoch !== generation) {
        return
      }
      if (status.registered && status.registered !== host.deviceId) {
        throw new PairingDenied()
      }
      // Revalidate the worktree instance before a suspended route can use a fresh socket.
      const catalog = await list(client)
      if (epoch !== generation) {
        return
      }
      attempts = 0
      batch(() => {
        places.set(catalog)
        updated.set(Date.now())
        warning.set('')
        info.set(status)
        state.set('connected')
        connection.set(client)
      })
      schedule(client, epoch)
    } catch (error) {
      lost(epoch, error)
    }
  }

  function retry() {
    void start()
  }
  function pause() {
    stop()
    if (state() !== 'denied') {
      state.set('paused')
    }
  }
  void start(initial)
  return {
    saved,
    drafts: saved.drafts,
    key: host.publicKeyB64,
    name: () => info()?.name || host.name,
    address: destination(host.endpoint),
    places,
    info,
    state,
    connection,
    updated,
    warning,
    refreshing,
    retry,
    pause,
    refresh
  }
}
export type Session = ReturnType<typeof session>
