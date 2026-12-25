import { tr } from '../i18n/language'
import { indexStatus } from './index-status'
import { signal, computed, effect, untracked, cleanup, batch } from 'nsh'
import { aiVaultLocalScanKey } from '../../../src/shared/ai-vault/scanning/ai-vault-local-scan-key'
import { AI_VAULT_SINGLE_HOST_LIST_TIMEOUT_MS } from '../../../src/shared/ai-vault/contracts/ai-vault-types'
import type { Desktop } from '../shell/desktop'
import { record, records, errorText } from '../shell/catalog'
import type { Agent } from '../workspaces/agents'
import { providers } from '../chat/open'
import {
  historyRow,
  listArgs,
  results,
  scopePaths,
  sessions,
  titles,
  type Scope,
  type Session,
  type Row
} from './records'

export function history(app: Desktop) {
  const scope = signal<Scope>('workspace')
  const query = signal('')
  const agent = signal<Agent>()
  const newest = signal(false)
  const generation = signal(0)
  const limit = signal(100)
  const { indexed, indexSummary, indexWarning, status } = indexStatus(app)
  const issues = signal<string[]>([])
  const error = signal('')
  const loading = signal(false)
  const scanned = signal(0)
  const progress = signal('')
  const fetched = signal<Session[]>([])
  const more = signal(false)
  const selected = signal('')
  const hits = signal<Row[]>([])
  const cursor = signal('')
  const searching = signal(false)
  const searchError = signal('')
  const paths = computed(() => JSON.stringify(scopePaths(app, scope())))
  const filter = computed(() => query().trim())
  const fullText = computed(() => indexed() && filter().length > 0)
  const rows = computed(() => {
    if (fullText()) {
      return hits()
    }
    const text = filter().toLowerCase()
    return fetched()
      .filter(
        (item) =>
          (!agent() || item.agent === agent()) &&
          (!text ||
            [
              item.title,
              item.cwd,
              item.branch,
              item.lastUserPrompt,
              ...item.previewMessages.map((p) => p.text)
            ].some((v) => v?.toLowerCase().includes(text)))
      )
      .map(historyRow)
      .sort((a, b) => b.time - a.time)
  })
  let key = ''
  let closed = false
  let lastScope = ''
  let request: AbortController | undefined
  let page: AbortController | undefined
  let forced = false
  function refresh() {
    forced = true
    generation.update((n) => n + 1)
  }
  function showMore() {
    limit.update((n) => Math.min(n + 200, 2000))
  }
  const stop = app.client.subscribe(
    'aiVault.subscribeScanProgress',
    {},
    (frame) => {
      if (
        !loading() ||
        !record(frame) ||
        frame.type !== 'progress' ||
        frame.scanKey !== key ||
        !record(frame.progress)
      ) {
        return
      }
      const { stage, read } = frame.progress
      progress.set(
        stage === 'reading' && record(read)
          ? tr('Reading {{done}} of {{total}} files', {
              done: Number(read.done) || 0,
              total: Number(read.total) || 0
            })
          : 'Finding sessions…'
      )
    },
    (reason) => {
      if (!closed) {
        indexWarning.set(errorText(reason))
      }
    }
  )
  async function load(mode: Scope, scopeKey: string, depth: number) {
    request?.abort()
    const controller = new AbortController()
    request = controller
    const cancel = controller.signal
    const force = forced
    forced = false
    batch(() => {
      fetched.set([])
      loading.set(true)
      scanned.set(0)
      selected.set('')
      more.set(false)
      progress.set('')
      error.set('')
      indexWarning.set('')
      issues.set([])
    })
    try {
      const roots: string[] = JSON.parse(scopeKey)
      const args = listArgs(mode, roots, depth)
      key = aiVaultLocalScanKey(args)
      const [value] = await Promise.all([
        app.client.call(
          'aiVault.listSessions',
          { ...args, force },
          AI_VAULT_SINGLE_HOST_LIST_TIMEOUT_MS,
          cancel
        ),
        status(cancel)
      ])
      if (cancel.aborted) {
        return
      }
      if (!record(value) || !Array.isArray(value.sessions) || value.cancelled) {
        throw new Error(tr('Session history could not be read.'))
      }
      const count = value.sessions.length
      const data = sessions(value.sessions, roots)
      const errors = records(value.issues).flatMap((row) =>
        typeof row.message === 'string' ? [row.message] : []
      )
      batch(() => {
        issues.set(errors)
        more.set(count >= depth && depth < 2000)
        scanned.set(Date.now())
        fetched.set(data)
        loading.set(false)
      })
      try {
        const titled = await titles(app, data, cancel)
        if (!cancel.aborted) {
          fetched.set(titled)
        }
      } catch (reason) {
        if (!cancel.aborted) {
          issues.update((old) => [...old, errorText(reason)])
        }
      }
    } catch (reason) {
      if (!cancel.aborted) {
        error.set(errorText(reason))
      }
    } finally {
      if (!cancel.aborted) {
        loading.set(false)
      }
    }
  }
  effect(() => {
    const mode = scope()
    const scopeKey = paths()
    const identity = mode + scopeKey
    generation()
    if (lastScope !== identity) {
      lastScope = identity
      limit.set(100)
    }
    const depth = limit()
    untracked(() => {
      void load(mode, scopeKey, depth)
    })
  })
  function cancelSearch() {
    page?.abort()
    page = undefined
  }
  async function find(after = '') {
    cancelSearch()
    const controller = new AbortController()
    const cancel = controller.signal
    page = controller
    searching.set(true)
    searchError.set('')
    try {
      const roots: string[] = JSON.parse(paths())
      const active = agent()
      const value = await app.client.call(
        'aiVault.searchSessions',
        {
          query: filter(),
          scope: 'conversation',
          freshness: after ? 'indexed' : 'wait-until-current',
          limit: 50,
          cursor: after || undefined,
          filters: {
            agents: active ? [active] : providers,
            sort: newest() ? 'newest' : 'relevance',
            scopePaths: roots.length ? roots : undefined
          }
        },
        60000,
        cancel
      )
      if (cancel.aborted) {
        return
      }
      const answer = results(value, fetched(), roots)
      const items = after ? [...hits(), ...answer.matches] : answer.matches
      const unique = new Map(items.map((item) => [item.key, item]))
      hits.set([...unique.values()])
      cursor.set(answer.cursor)
      void status(cancel)
    } catch (reason) {
      if (!cancel.aborted) {
        searchError.set(errorText(reason))
        cursor.set('')
      }
    } finally {
      if (!cancel.aborted) {
        searching.set(false)
      }
    }
  }
  effect(() => {
    const text = filter()
    paths()
    scope()
    newest()
    agent()
    const enabled = indexed()
    const ready = !loading() && !!scanned() && !error()
    cancelSearch()
    batch(() => {
      selected.set('')
      hits.set([])
      cursor.set('')
      searchError.set('')
      searching.set(!!text && enabled && ready)
    })
    if (!text || !enabled || !ready) {
      return
    }
    const timer = setTimeout(() => {
      void find()
    }, 240)
    return () => clearTimeout(timer)
  })
  cleanup(() => {
    closed = true
    request?.abort()
    cancelSearch()
    void stop().catch(() => {})
  })
  return {
    scope,
    query,
    agent,
    newest,
    refresh,
    showMore,
    more,
    selected,
    rows,
    issues,
    error,
    loading,
    scanned,
    progress,
    indexed,
    indexSummary,
    indexWarning,
    cursor,
    fullText,
    searching,
    searchError,
    next: () => find(cursor())
  }
}
export type History = ReturnType<typeof history>
