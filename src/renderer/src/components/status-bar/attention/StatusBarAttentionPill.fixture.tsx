import { useState } from 'react'
import type React from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { useTranslate } from '@/i18n/use-translate'
import { EMPTY_RESUME_HOST, type ResumeHostSummary } from './attention-summary'
import { skillUpdateNotice, type AttentionUpdateNotice } from './attention-update-notices'
import type { AttentionHostRow } from './StatusBarAttentionPopover'
import {
  StatusBarAttentionPillPresenter,
  type StatusBarAttentionHandlers,
  type StatusBarAttentionInput
} from './StatusBarAttentionPill'

// Invented computers and agents only.
const host = (
  key: string,
  name: string | null,
  summary: Partial<ResumeHostSummary>
): AttentionHostRow => ({
  key,
  name,
  summary: { ...EMPTY_RESUME_HOST, ...summary },
  revision: 'fixture'
})
const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`)

type Scenario = {
  hosts: AttentionHostRow[]
  updates: 'all' | 'none'
  /** Buttons above the bar that clear and republish everything (stale open-state check). */
  toggles?: boolean
}

// Read back from the page as window.__attentionLog during the interaction check.
const actionLog: string[] = []
function log(entry: string): void {
  actionLog.push(entry)
  console.info(`[attention-fixture] ${entry}`)
}
// An invented computer whose occurrence is mid-dismissal, so it refuses Resume and Retry.
const BUSY_KEY = 'env-busy'
const handlersFor = (hosts: readonly AttentionHostRow[]): StatusBarAttentionHandlers => ({
  onShowHost: (key) => log(`show ${key}`),
  onResumeHost: (key) => {
    log(`resume ${key}`)
    return key === BUSY_KEY ? 'busy' : 'accepted'
  },
  onRetryHost: (key) => {
    log(`retry ${key}`)
    return key === BUSY_KEY ? 'busy' : 'accepted'
  },
  onResumeAll: () => {
    log('resume all')
    return hosts
      .filter((host) => host.summary.pendingIds.length > 0)
      .map((host) => ({ key: host.key, admission: host.key === BUSY_KEY ? 'busy' : 'accepted' }))
  },
  onOpenUpdate: (id) => log(`open ${id}`)
})

function Bar({ hosts, updates, toggles }: Scenario): React.JSX.Element {
  const t = useTranslate()
  const [cleared, setCleared] = useState(false)
  const notices: AttentionUpdateNotice[] =
    updates === 'all'
      ? [
          skillUpdateNotice(
            {
              state: 'error',
              targetKey: 'local',
              names: ['example'],
              finishedAt: 1,
              message: 'x'
            },
            t
          )
        ].filter((notice): notice is AttentionUpdateNotice => notice !== null)
      : []
  const input: StatusBarAttentionInput = cleared
    ? { hosts: [], notices: [] }
    : {
        hosts,
        notices
      }
  return (
    <div className="flex h-[30rem] flex-col justify-end bg-background">
      {toggles ? (
        <div className="mb-auto flex gap-2 p-2 text-xs">
          <button type="button" data-fixture-clear="" onClick={() => setCleared(true)}>
            Clear
          </button>
          <button type="button" data-fixture-republish="" onClick={() => setCleared(false)}>
            Republish
          </button>
        </div>
      ) : null}
      <div
        data-orca-status-bar=""
        className="relative flex h-6 min-h-[24px] items-center gap-4 overflow-clip bg-background px-3.5 text-xs whitespace-nowrap"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 text-muted-foreground">
          <span>Used</span>
          <span className="tabular-nums text-foreground">34%</span>
          <span className="tabular-nums text-foreground">20%</span>
        </div>
        <StatusBarAttentionPillPresenter input={input} handlers={handlersFor(input.hosts)} />
      </div>
    </div>
  )
}

function scenario(value: Scenario, width = 600) {
  return defineFixture({
    width,
    setup: () => Reflect.set(window, '__attentionLog', actionLog),
    render: () => <Bar {...value} />
  })
}

export const resumeOneComputer = scenario({
  hosts: [host('local', null, { pendingIds: ids('l', 5) })],
  updates: 'none'
})

export const twoComputers = scenario({
  hosts: [
    host('env-studio', 'studio-mac', { pendingIds: ids('s', 2) }),
    host('env-build', 'build-box', { pendingIds: ids('b', 5) })
  ],
  updates: 'none'
})

export const worstCase = scenario({
  hosts: [
    host('local', null, { pendingIds: ids('l', 3) }),
    host('env-long', 'studio-mac-upstairs-office-render-node-2', {
      pendingIds: ids('s', 2)
    }),
    host('env-build', 'build-box', {
      running: { done: 2, total: 5 },
      failureIds: ['f1'],
      retryIds: ['f1']
    })
  ],
  updates: 'all'
})

export const busyHost = scenario({
  hosts: [
    host('local', null, { pendingIds: ids('l', 2) }),
    host(BUSY_KEY, 'build-box', {
      pendingIds: ids('b', 3),
      failureIds: ['f1'],
      retryIds: ['f1']
    })
  ],
  updates: 'none'
})

export const unconfirmedOnly = scenario({
  hosts: [
    host('env-build', 'build-box', {
      failureIds: ['f1', 'f2'],
      unconfirmed: true
    })
  ],
  updates: 'none'
})

export const updatesOnly = scenario({ hosts: [], updates: 'all' })

export const staleOpenCheck = scenario({
  hosts: [],
  updates: 'all',
  toggles: true
})

export const calm = scenario({ hosts: [], updates: 'none' })
