import { tr } from '../i18n/language'
import { computed, effect, signal } from 'nsh'
import {
  buildDefaultGitHistoryColorMap,
  buildGitHistoryViewModels,
  getGitHistoryItemColor,
  getGitHistoryItemLaneIndex,
  type GitHistoryItemViewModel
} from '../../../src/shared/git/history/git-history-graph'
import type {
  GitHistoryGraphColorId,
  GitHistoryResult,
  GitHistoryItem
} from '../../../src/shared/git/history/git-history-types'
import type { Desktop } from '../shell/desktop'
import { record, errorText } from '../shell/catalog'
import { status } from './status'
import type { GitService } from './service'

function history(value: unknown): value is GitHistoryResult {
  return (
    record(value) &&
    Array.isArray(value.items) &&
    value.items.every(
      (item) =>
        record(item) &&
        typeof item.id === 'string' &&
        typeof item.subject === 'string' &&
        Array.isArray(item.parentIds)
    )
  )
}

export function timeline(git: GitService) {
  const filter = signal('all')
  const active = signal('')
  const data = signal<GitHistoryResult>()
  const error = signal('')
  const loading = signal(false)
  const version = signal(0)
  const head = computed(() => JSON.stringify([git.state()?.head, git.state()?.branch]))
  const refresh = () => version.update((v) => v + 1)
  const rows = computed(() => {
    const page = data()
    return page
      ? buildGitHistoryViewModels(
          page.items,
          buildDefaultGitHistoryColorMap(page),
          page.currentRef,
          page.remoteRef,
          page.baseRef
        )
      : []
  })
  const selected = computed(
    () => data()?.items.find((item) => item.id === active()) ?? data()?.items[0]
  )
  let pending: AbortController | undefined
  async function load(id: string, ref: string, previous?: GitHistoryResult) {
    pending?.abort()
    pending = new AbortController()
    const signal = pending.signal
    loading.set(true)
    error.set('')
    try {
      const result = await git.read(
        id,
        'history',
        {
          refs: ref === 'all' || ref === 'head' ? ref : [ref],
          historyToken: previous?.historyToken,
          limit: 50,
          skip: previous?.items.length ?? 0
        },
        signal
      )
      if (signal.aborted) {
        return
      }
      if (!history(result)) {
        throw new Error(tr('Unable to read commit history.'))
      }
      if (previous && (result.historyChanged || result.skip !== previous.items.length)) {
        refresh()
        return
      }
      data.set({ ...result, items: [...(previous?.items ?? []), ...result.items] })
    } catch (reason) {
      if (!signal.aborted) {
        error.set(errorText(reason))
      }
    } finally {
      if (!signal.aborted) {
        loading.set(false)
      }
    }
  }
  effect(() => {
    const id = git.current()
    head()
    version()
    const ref = filter()
    data.set(undefined)
    if (id) {
      void load(id, ref)
    }
    return () => pending?.abort()
  })
  function more() {
    const id = git.current()
    if (id && data()?.hasMore && !loading()) {
      void load(id, filter(), data())
    }
  }
  return { filter, active, rows, data, selected, refresh, error, loading, more }
}

// The lane positions and colors are shared with the desktop history renderer.
export function laneImage(vm: GitHistoryItemViewModel, dark: boolean) {
  const palette: Record<GitHistoryGraphColorId, string> = {
    'git-graph-ref': dark ? '#3794ff' : '#007acc',
    'git-graph-remote-ref': '#b66dff',
    'git-graph-base-ref': '#ea5c00',
    'git-graph-lane-1': '#ffb000',
    'git-graph-lane-2': '#dc267f',
    'git-graph-lane-3': dark ? '#ce9178' : '#994f00',
    'git-graph-lane-4': '#40b0a6',
    'git-graph-lane-5': '#b66dff'
  }
  const x = (i: number) => 11 + i * 14
  const center = x(getGitHistoryItemLaneIndex(vm))
  const color = palette[getGitHistoryItemColor(vm)]
  const { inputSwimlanes: before, outputSwimlanes: after, historyItem: item } = vm
  const width = x(Math.max(before.length, after.length, getGitHistoryItemLaneIndex(vm) + 1))
  const edges: string[] = []
  for (const [index, node] of before.entries()) {
    if (node.id === item.id) {
      edges.push(`<path stroke="${palette[node.color]}" d="M${x(index)} 0 L${center} 12"/>`)
      continue
    }
    const next = after.findIndex((n) => n.id === node.id)
    if (next !== -1) {
      edges.push(
        `<path stroke="${palette[node.color]}" d="M${x(index)} 0 C${x(index)} 17 ${x(next)} 7 ${x(next)} 24"/>`
      )
    }
  }
  for (const parent of item.parentIds) {
    const index = after.findLastIndex((node) => node.id === parent)
    if (index !== -1) {
      edges.push(
        `<path stroke="${palette[after[index].color]}" d="M${center} 12 Q${x(index)} 12 ${x(index)} 24"/>`
      )
    }
  }
  const dot = `<circle cx="${center}" cy="12" r="${vm.kind === 'HEAD' ? 5.5 : 4.5}" fill="${color}"/>`
  const marker = vm.kind === 'HEAD' ? `<circle cx="${center}" cy="12" r="1.75" fill="white"/>` : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 2}" height="48" viewBox="0 0 ${width} 24" stroke-width="2" fill="none">${edges.join('')}${dot}${marker}</svg>`
  return { width, src: `data:image/svg+xml,${encodeURIComponent(svg)}` }
}

export function commitAction(
  app: Desktop,
  item: GitHistoryItem,
  action: 'revert' | 'cherryPick' | 'checkout' | 'createBranch'
) {
  const { source: git } = app
  const id = git.current()
  const initial = git.state()
  const title = {
    revert: 'Revert',
    cherryPick: 'Cherry-pick',
    checkout: 'Check out commit',
    createBranch: 'Create branch here'
  }[action]
  const commitId = item.id
  const run = (name?: string) =>
    git.run(
      title,
      async (call) => {
        git.ensureSaved()
        const latest = status(await call('status'))
        if (latest.head !== initial?.head || latest.branch !== initial.branch) {
          throw new Error(tr('The branch changed. Review this operation and try again.'))
        }
        if (latest.operation !== 'unknown' || latest.entries.length) {
          throw new Error(tr('Finish any Git operation and commit or discard changes first.'))
        }
        const params =
          action === 'createBranch'
            ? { name: name?.trim(), startPoint: commitId }
            : action === 'checkout'
              ? { branch: commitId, detached: true }
              : { commitId }
        const reply = await call(action, params)
        if (
          record(reply) &&
          reply.outcome &&
          reply.outcome !== 'landed' &&
          reply.outcome !== 'completed'
        ) {
          throw new Error(String(reply.message || reply.outcome))
        }
        await app.catalog.refresh()
      },
      id
    )
  if (action === 'createBranch') {
    app.open({ kind: 'title', title: tr(title), initial: '', save: run })
    return
  }
  app.open({
    kind: 'confirm',
    title: tr('{{action}} {{commit}}?', {
      action: tr(title),
      commit: item.displayId || item.id.slice(0, 7)
    }),
    description: `${item.subject}\n${action === 'checkout' ? tr('You will be in detached HEAD state.') : tr('This will create a new commit on {{branch}}.', { branch: initial?.branch || 'HEAD' })}`,
    action: tr(title),
    run: () => run()
  })
}
