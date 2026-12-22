import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LAYOUT_CACHE_ORACLE_ENV } from '../../../../shared/workspace-layout/layout-cache-oracle-diff'
import {
  getDefaultSettings,
  getDefaultWorkspaceSession
} from '../../../../shared/orca-profiles/constants'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { prepareRuntimePtySpawn } from '../../../ipc/pty/runtime/spawn-preflight'
import { makeRuntimePtySpawnTestDeps } from '../../../ipc/pty/runtime/spawn-preflight-test-deps-fixture'
import { createRuntimePtySpawnState } from '../../../ipc/pty/runtime/spawn-state'
import { OrcaRuntimeService } from '../../orca-runtime'
import {
  withDurableRuntimeStore,
  withRuntimePaneAdmission
} from '../../construction/test-context/runtime-durable-store-fixture'
import type { LayoutCommandRunOptions, WindowLayoutCommand } from '../layout/runtime-layout-apply'
import type { RestoredPane, StartedPty } from '../recovery/restored-pane-start'

const TAB_ID = 'tab_codex_restart'
const LEAF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const THREAD_ID = '00000000-0000-4000-8000-000000000786'
const OLD_PTY = 'pty-old'

// The selected home's index recovery reads its state DB on the foreign SQLite reader worker.
vi.mock(
  import('../../../codex/history/index/codex-state-db-backfill-recovery'),
  async (original) => ({
    ...(await original()),
    ensureCodexStateDbBackfillRecoveryStarted: async () => {}
  })
)

/** Main's side of a layout command, as the layout writer runs it. */
class LayoutCommandRunProbe extends OrcaRuntimeService {
  commandRun(command: WindowLayoutCommand): LayoutCommandRunOptions | undefined {
    return this.layoutCommandRun(command)
  }

  startPane(command: WindowLayoutCommand, pane: RestoredPane): Promise<StartedPty | null> {
    return this.startLayoutCommandPane(command, pane)
  }
}

let dataDir = ''

beforeEach(async () => {
  vi.stubEnv(LAYOUT_CACHE_ORACLE_ENV, '1')
  dataDir = await mkdtemp(join(tmpdir(), 'orca-restart-pane-codex-'))
  vi.stubEnv('ORCA_USER_DATA_PATH', dataDir)
  // The system Codex home (~/.codex) is trusted for resume: keep it inside the temp dir.
  vi.stubEnv('HOME', join(dataDir, 'home'))
  vi.stubEnv('USERPROFILE', join(dataDir, 'home'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await rm(dataDir, { recursive: true, force: true })
})

async function runningCodexPane(agent: 'codex' | null = 'codex') {
  const repoPath = join(dataDir, 'repo')
  await mkdir(repoPath)
  const worktreeId = `repo::${repoPath}`
  const repo = {
    id: 'repo',
    path: repoPath,
    displayName: 'repo',
    badgeColor: 'blue',
    addedAt: 1,
    kind: 'folder' as const
  }
  const rolloutPath = join(dataDir, 'home', '.codex', 'sessions', `rollout-${THREAD_ID}.jsonl`)
  const settings = getDefaultSettings(dataDir)
  let session: WorkspaceSessionState = {
    ...getDefaultWorkspaceSession(),
    tabsByWorktree: {
      [worktreeId]: [
        {
          id: TAB_ID,
          ptyId: OLD_PTY,
          worktreeId,
          title: 'Codex',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 1,
          ...(agent ? { launchAgent: agent } : {})
        }
      ]
    },
    terminalLayoutsByTabId: {
      [TAB_ID]: {
        root: { type: 'leaf', leafId: LEAF_ID },
        activeLeafId: LEAF_ID,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAF_ID]: OLD_PTY }
      }
    },
    sleepingAgentSessionsByPaneKey: agent
      ? {
          [PANE_KEY]: {
            worktreeId,
            tabId: TAB_ID,
            paneKey: PANE_KEY,
            agent,
            origin: 'live',
            prompt: '',
            state: 'done',
            capturedAt: 1,
            updatedAt: 1,
            providerSession: { key: 'session_id', id: THREAD_ID, transcriptPath: rolloutPath }
          }
        }
      : {}
  }
  const bindPane = (ptyId: string | null): void => {
    const layout = session.terminalLayoutsByTabId[TAB_ID]!
    session = {
      ...session,
      terminalLayoutsByTabId: {
        ...session.terminalLayoutsByTabId,
        [TAB_ID]: { ...layout, ptyIdsByLeafId: ptyId ? { [LEAF_ID]: ptyId } : {} }
      }
    }
  }
  const store = withDurableRuntimeStore(
    withRuntimePaneAdmission({
      getWorkspaceSession: () => session,
      getWorkspaceSessionHostIds: () => ['local'],
      setWorkspaceSession: (next: WorkspaceSessionState) => {
        session = next
      },
      getSettings: () => settings,
      getRepos: () => [repo],
      getRepo: (id: string) => (id === repo.id ? repo : undefined),
      getAllWorktreeMeta: () => ({}),
      setWorktreeMeta: (_target: unknown, updates: Record<string, unknown>) => updates,
      persistPtyBinding: () => true,
      flushOrThrow: () => undefined
    })
  )
  const spawnDeps = {
    ...makeRuntimePtySpawnTestDeps(),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fake carries the binding checks preflight makes.
    store: store as never,
    getSettings: () => settings
  }
  const spawned: { codexHome?: string | null; command?: string; afterOldExit?: boolean } = {}
  const killed: string[] = []
  const exited = new Set<string>()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fake carries every store method a pane start reaches.
  const runtime = new LayoutCommandRunProbe(store as never)
  runtime.registerPty(OLD_PTY, worktreeId, null, { tabId: TAB_ID, leafId: LEAF_ID })
  /** The killed Codex's exit, which reaches main after its kill returned; -1 certifies no death. */
  const exitOld = async (exitCode = 0): Promise<void> => {
    exited.add(OLD_PTY)
    await runtime.onPtyExit(OLD_PTY, exitCode)
  }
  runtime.setPtyController({
    write: () => true,
    kill: (ptyId) => {
      killed.push(ptyId)
      return true
    },
    getForegroundProcess: async () => null,
    spawn: async (spawnArgs) => {
      const ctx = createRuntimePtySpawnState(spawnDeps, spawnArgs)
      await prepareRuntimePtySpawn(ctx)
      spawned.codexHome = ctx.selectedCodexHomePath
      spawned.afterOldExit = exited.has(OLD_PTY)
      spawned.command = ctx.launchCommand
      bindPane('pty-new')
      runtime.registerPty('pty-new', worktreeId, null, { tabId: TAB_ID, leafId: LEAF_ID })
      return { id: 'pty-new' }
    }
  })
  const pane: RestoredPane = { worktreeId, tabId: TAB_ID, leafId: LEAF_ID }
  const target = { workspace: worktreeId, tabId: TAB_ID, paneKey: PANE_KEY }
  const restartCommand: WindowLayoutCommand = { type: 'restartPane', ...target }
  const startCommand: WindowLayoutCommand = { type: 'startPane', ...target }
  /** Main's restartPane: the stop before its write, the write's cleared binding, then the start. */
  const beginRestart = (): Promise<StartedPty | null> => {
    expect(runtime.commandRun(restartCommand)?.stopBeforeWrite?.([OLD_PTY])).toBe(true)
    bindPane(null)
    return runtime.startPane(restartCommand, pane)
  }
  const restart = async (): Promise<StartedPty | null> => {
    const started = beginRestart()
    if (killed.includes(OLD_PTY)) {
      await exitOld()
    }
    return started
  }
  return {
    runtime,
    spawned,
    pane,
    restartCommand,
    startCommand,
    bindPane,
    beginRestart,
    exitOld,
    restart
  }
}

describe('restarting local terminals', () => {
  it('waits for the old Codex writer before resuming the same thread without selecting a home', async () => {
    const pane = await runningCodexPane()
    const waitForExit = vi.spyOn(pane.runtime, 'waitForPtyExitRecord')
    await pane.restart()
    expect(waitForExit).toHaveBeenCalledWith(OLD_PTY, expect.any(Number))
    expect(pane.spawned.afterOldExit).toBe(true)
    expect(pane.spawned.codexHome).toBeNull()
    expect(pane.spawned.command).toContain(THREAD_ID)
  })

  it('keeps the thread when no exit is reported within the bounded wait', async () => {
    const pane = await runningCodexPane()
    vi.spyOn(pane.runtime, 'waitForPtyExitRecord').mockResolvedValue(false)
    await pane.beginRestart()
    expect(pane.spawned.codexHome).toBeNull()
    expect(pane.spawned.command).toContain(THREAD_ID)
  })

  it('does not wait for a Codex lock when restarting an ordinary shell', async () => {
    const pane = await runningCodexPane(null)
    const waitForExit = vi.spyOn(pane.runtime, 'waitForPtyExitRecord')
    await expect(pane.beginRestart()).resolves.toMatchObject({ id: 'pty-new' })
    expect(waitForExit).not.toHaveBeenCalled()
  })
})
