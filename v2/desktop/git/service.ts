import { status, type Status } from './status'
import { compareIndex } from './guards'
import { computed, effect, signal, type Accessor, type Signal } from 'nsh'
import type { GitStatusEntry } from '../../../src/shared/git/status/git-status-types'
import {
  canStageStatusEntry,
  canUnstageStatusEntry
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import type { RuntimeRpcClient } from '../runtime'
import type { Documents } from '../editor/buffers'
import { errorText, record, records, type Workspace } from '../shell/catalog'

export type Change = GitStatusEntry
type Job = (method: string, params?: Record<string, unknown>) => Promise<unknown>
export function createGit(
  client: RuntimeRpcClient,
  tree: Accessor<Workspace | undefined>,
  enabled: Accessor<boolean>,
  version: Signal<number>,
  documents: Documents,
  notice: (message: string) => void
) {
  const current = computed(() => (enabled() ? tree()?.id : undefined))
  const state = signal<Status>()
  const error = signal('')
  const pending = signal('')
  const changes = computed(() => state()?.entries ?? [])
  const staged = computed(() => changes().filter(canUnstageStatusEntry))
  const ready = computed(() => !!state() && !pending() && !error())
  const refresh = () => version.update((n) => n + 1)
  const messages = signal<Record<string, string>>({})
  const message = computed(() => messages()[current() ?? ''] ?? '')
  function setMessage(text: string, id = current()) {
    if (id) {
      messages.update((all) => ({ ...all, [id]: text }))
    }
  }
  function read(
    id: string,
    method: string,
    args: Record<string, unknown> = {},
    cancel?: AbortSignal
  ) {
    return client.call(`git.${method}`, { ...args, worktree: `id:${id}` }, 30000, cancel)
  }
  let last: string | undefined
  effect(() => {
    const id = current()
    version()
    if (last !== id) {
      last = id
      state.set(undefined)
      error.set('')
    }
    if (!id || pending()) {
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void read(id, 'status', {}, controller.signal)
        .then(status)
        .then((result) => {
          if (!controller.signal.aborted) {
            state.set(result)
            error.set('')
          }
        })
        .catch((reason) => {
          if (!controller.signal.aborted) {
            state.set(undefined)
            error.set(errorText(reason))
          }
        })
    }, 75)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  })
  function ensureSaved(paths?: string[]) {
    const root = tree()?.path
    const dirty = [...documents.dirty()].some(
      (file) =>
        root &&
        file.startsWith(`${root}/`) &&
        (!paths || paths.includes(file.slice(root.length + 1)))
    )
    if (dirty) {
      throw new Error('Save or discard the open edits before changing these files.')
    }
  }
  async function run(
    title: string,
    action: (call: Job, initial: Status, id: string) => Promise<void>,
    expected = current()
  ) {
    const id = current()
    const initial = state()
    if (!id || !initial || error() || expected !== id) {
      throw new Error('Select the original workspace and try again.')
    }
    if (pending()) {
      throw new Error(`${pending()} is still running.`)
    }
    pending.set(title)
    const call: Job = async (method, args = {}) => {
      if (current() !== id) {
        throw new Error('The active workspace changed.')
      }
      const result = await client.call(`git.${method}`, { ...args, worktree: `id:${id}` }, 180000)
      if (record(result)) {
        if (result.ok === false || result.success === false || result.error) {
          throw new Error(String(result.error ?? result.message ?? `${title} failed.`))
        }
        if (result.autostashConflict) {
          throw new Error('Resolve conflicts in the restored local changes.')
        }
      }
      return result
    }
    try {
      const latest = status(await call('status'))
      if (
        latest.head !== initial.head ||
        latest.branch !== initial.branch ||
        latest.operation !== initial.operation ||
        latest.identity !== initial.identity
      ) {
        throw new Error('The Git state changed. Review it and try again.')
      }
      await action(call, latest, id)
    } finally {
      pending.set('')
      refresh()
    }
  }
  async function update(kind: 'stage' | 'unstage', items: Change[], id = current()) {
    const allow = {
      stage: canStageStatusEntry,
      unstage: canUnstageStatusEntry
    }[kind]
    const filePaths = items
      .filter(allow)
      .flatMap((item) =>
        kind === 'unstage' && item.status === 'renamed' && item.oldPath
          ? [item.path, item.oldPath]
          : [item.path]
      )
    if (!filePaths.length) {
      throw new Error('No eligible files.')
    }
    return run(
      kind,
      async (call) => {
        ensureSaved(filePaths)
        const bulk = { stage: 'bulkStage', unstage: 'bulkUnstage' }[kind]
        await (filePaths.length === 1
          ? call(kind, { filePath: filePaths[0] })
          : call(bulk, { filePaths }))
      },
      id
    )
  }
  function commit(
    include: boolean,
    id = current(),
    original = state(),
    validate?: () => Promise<void>
  ) {
    const text = message().trim()
    return run(
      'Commit',
      async (call, initial, workspace) => {
        if (!text) {
          throw new Error('Enter a commit message.')
        }
        await validate?.()
        const latest = status(await call('status'))
        compareIndex(original ?? initial, latest, include)
        if (
          latest.operation !== 'unknown' ||
          latest.entries.some((e) => e.conflictStatus === 'unresolved')
        ) {
          throw new Error('Resolve all conflicts before committing.')
        }
        const list = latest.entries
          .filter(include ? canStageStatusEntry : canUnstageStatusEntry)
          .map((e) => e.path)
        if (!list.length) {
          throw new Error('There are no files to commit.')
        }
        ensureSaved(list)
        if (include) {
          await call('bulkStage', { filePaths: list })
        }
        await call('commit', { message: text })
        if (messages()[workspace]?.trim() === text) {
          setMessage('', workspace)
        }
        notice('Committed changes.')
      },
      id
    )
  }
  function remote(kind: 'push' | 'pull' | 'fetch' | 'sync') {
    return run(kind, async (call, initial) => {
      if (kind === 'fetch') {
        await call('fetch')
        return
      }
      if (kind === 'pull' || kind === 'sync') {
        ensureSaved()
        await call('pull', { forSync: kind === 'sync' })
      }
      if (kind === 'push' || kind === 'sync') {
        await call('push', { publish: !initial.upstream })
      }
      notice(`Git ${kind} completed.`)
    })
  }
  function branch(kind: 'local' | 'remote' | 'new' | 'rebase', name: string, id = current()) {
    return run(
      kind === 'rebase' ? 'Rebase' : 'Switch branch',
      async (call) => {
        ensureSaved()
        if (!name.trim() || name.startsWith('-')) {
          throw new Error('Enter a branch name.')
        }
        await (kind === 'rebase'
          ? call('rebaseFromBase', { baseRef: name })
          : call('switchBranch', { target: { kind, name } }))
      },
      id
    )
  }
  async function refs(id: string, signal: AbortSignal) {
    return records(await read(id, 'refs', {}, signal)).flatMap((ref) =>
      typeof ref.name === 'string' &&
      (ref.category === 'branches' || ref.category === 'remote branches')
        ? [{ name: ref.name, remote: ref.category === 'remote branches', path: ref.worktreePath }]
        : []
    )
  }
  function suggest() {
    return run('Generate message', async (call, _, id) => {
      const before = message()
      const reply = await call('generateCommitMessage', { defaultTuiAgent: null })
      const text = typeof reply === 'string' ? reply : record(reply) ? reply.message : undefined
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('No commit message was returned.')
      }
      if ((messages()[id] ?? '') === before) {
        setMessage(text, id)
      }
    })
  }
  return {
    state,
    current,
    changes,
    staged,
    ready,
    error,
    pending,
    message,
    setMessage,
    refresh,
    read,
    run,
    ensureSaved,
    update,
    commit,
    remote,
    branch,
    refs,
    suggest
  }
}
export type GitService = ReturnType<typeof createGit>
