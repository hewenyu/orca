import type { OwnedMobileTerminalCreateOptions } from '../../terminal/launch/mobile-terminal-create'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { getDefaultWorkspaceSession } from '../../../../shared/orca-profiles/constants'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import {
  partialRuntimeStore,
  storeFolderWorkspace
} from '../../construction/test-context/runtime-store-partial-fixture'
import { withDurableRuntimeStore } from '../../construction/test-context/runtime-durable-store-fixture'
import { registerBoundPty } from '../../terminal/layout/bind-first-pane.test-fixture'

const WORKSPACE = 'folder:ws'
const TAB = 'tab-1'
const LEAF = '11111111-1111-4111-8111-111111111111'
const RUNNING = 'pty-relaunched'
const BEFORE = 'pty-before-relaunch'
const savedTab: TerminalTab = {
  id: TAB,
  ptyId: BEFORE,
  worktreeId: WORKSPACE,
  title: 'Terminal',
  customTitle: null,
  color: null,
  sortOrder: 0,
  createdAt: 1
}

let folder: string
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  rmSync(folder, { recursive: true, force: true })
})

const providerSession: AgentProviderSessionMetadata = {
  key: 'session_id',
  id: 'conversation',
  transcriptPath: '/home/user/.claude/projects/ws/conversation.jsonl'
}

function savedLayout(savedPtyId: string, savedTabs: TerminalTab[]): WorkspaceSessionState {
  return {
    ...getDefaultWorkspaceSession(),
    tabsByWorktree: { [WORKSPACE]: savedTabs },
    terminalLayoutsByTabId: {
      [TAB]: {
        root: { type: 'leaf', leafId: LEAF },
        activeLeafId: LEAF,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAF]: savedPtyId }
      }
    },
    sleepingAgentSessionsByPaneKey: {
      [`${TAB}:${LEAF}`]: {
        paneKey: `${TAB}:${LEAF}`,
        tabId: TAB,
        worktreeId: WORKSPACE,
        agent: 'claude',
        providerSession,
        prompt: '',
        state: 'working',
        capturedAt: 1,
        updatedAt: 1
      }
    }
  }
}

/** The agent's terminal starts bound to its pane, then the saved layout changes under it. */
function runtimeWithSavedLayout(savedPtyId: string, savedTabs: TerminalTab[]) {
  folder = mkdtempSync(join(tmpdir(), 'orca-restart-in-place-'))
  let session = savedLayout(RUNNING, [{ ...savedTab, ptyId: RUNNING }])
  const workspace = storeFolderWorkspace({
    id: 'ws',
    projectGroupId: 'group',
    folderPath: folder
  })
  const store = withDurableRuntimeStore(
    partialRuntimeStore({
      getFolderWorkspaces: () => [workspace],
      getFolderWorkspace: () => workspace,
      getWorkspaceSession: () => session,
      setWorkspaceSession: (next: WorkspaceSessionState) => {
        session = next
      }
    })
  )
  const runtime = new OrcaRuntimeService(store)
  const stopped: string[] = []
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    stopAndWait: async (ptyId: string) => {
      stopped.push(ptyId)
      return true
    },
    getForegroundProcess: async () => 'claude'
  })
  registerBoundPty(runtime, RUNNING, WORKSPACE, null, { tabId: TAB, leafId: LEAF })
  session = savedLayout(savedPtyId, savedTabs)
  return { runtime, stopped, store }
}

const savedLayoutsThatRefuse = [
  ['gives its pane to another terminal', BEFORE, [savedTab]],
  ['no longer has its tab', RUNNING, []]
] satisfies [string, string, TerminalTab[]][]

it.each(savedLayoutsThatRefuse)(
  'keeps the agent terminal running when the saved layout %s',
  async (_case, savedPtyId, savedTabs) => {
    const { runtime, stopped } = runtimeWithSavedLayout(savedPtyId, savedTabs)

    const result = await runtime.restartAgentPaneInPlace(RUNNING, {
      agent: 'claude',
      providerSession
    })

    expect({ result, stopped }).toEqual({
      result: { ok: false, reason: 'not_local' },
      stopped: []
    })
  }
)

const codexRestartSpec = {
  agent: 'codex' as const,
  providerSession: {
    key: 'session_id' as const,
    id: '019b-codex-thread',
    transcriptPath: '/home/user/.codex/sessions/2026/12/08/rollout-019b-codex-thread.jsonl'
  }
}

it('refuses before stopping a Windows pane whose Codex chat was recorded in Linux', async () => {
  const { runtime, stopped } = runtimeWithSavedLayout(RUNNING, [{ ...savedTab, ptyId: RUNNING }])
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    stopAndWait: async (ptyId: string) => {
      stopped.push(ptyId)
      return true
    },
    getForegroundProcess: async () => 'codex'
  })
  const platformSpy = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  try {
    const result = await runtime.restartAgentPaneInPlace(RUNNING, codexRestartSpec)
    expect({ result, stopped }).toEqual({
      result: { ok: false, reason: 'no_resume_command' },
      stopped: []
    })
  } finally {
    platformSpy.mockRestore()
  }
})

it('reports stop_failed without running a replacement when Codex cannot stop', async () => {
  const { runtime: rt1 } = runtimeWithSavedLayout(RUNNING, [{ ...savedTab, ptyId: RUNNING }])
  rt1.setPtyController({
    write: () => true,
    kill: () => true,
    stopAndWait: async () => false,
    getForegroundProcess: async () => 'codex'
  })
  expect(await rt1.restartAgentPaneInPlace(RUNNING, codexRestartSpec)).toEqual({
    ok: false,
    reason: 'stop_failed'
  })
})

it('releases pane-create claim when stopAndWait throws', async () => {
  const { runtime } = runtimeWithSavedLayout(RUNNING, [{ ...savedTab, ptyId: RUNNING }])
  const released = vi.fn()
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    claimStablePaneCreate: () => released,
    stopAndWait: async () => {
      throw new Error('daemon_stop_boom')
    },
    getForegroundProcess: async () => 'claude'
  })
  expect(
    await runtime.restartAgentPaneInPlace(RUNNING, { agent: 'claude', providerSession })
  ).toEqual({
    ok: false,
    reason: 'stop_failed'
  })
  expect(released).toHaveBeenCalledTimes(1)
})

it('passes the old pane buffer as historySeed and stops without keepHistory', async () => {
  vi.useFakeTimers()
  const { runtime } = runtimeWithSavedLayout(RUNNING, [{ ...savedTab, ptyId: RUNNING }])
  const stopAndWait = vi.fn(async () => true)
  const spawnCalls: unknown[] = []
  const write = vi.fn(() => true)
  runtime.setPtyController({
    write,
    kill: () => true,
    stopAndWait,
    serializeProviderBuffer: async () => ({
      data: 'PRIOR-OUTPUT-MARKER\r\n',
      cols: 80,
      rows: 24,
      seq: 1,
      source: 'headless' as const
    }),
    spawn: async (opts) => {
      spawnCalls.push(opts)
      return { id: 'pty-replacement' }
    },
    getForegroundProcess: async () => 'claude'
  })
  const ready = Promise.withResolvers<OwnedMobileTerminalCreateOptions>()
  const created = Promise.withResolvers<void>()
  const createSpy = vi.fn(
    async (...[, , , opts]: [unknown, unknown, unknown, OwnedMobileTerminalCreateOptions]) => {
      ready.resolve(opts)
      await created.promise
      return { tab: { status: 'ready', ptyId: 'pty-replacement' } }
    }
  )
  Object.defineProperty(runtime, 'createRuntimeOwnedMobileSessionTerminal', {
    value: createSpy,
    configurable: true
  })

  const restart = runtime.restartAgentPaneInPlace(RUNNING, {
    agent: 'claude',
    providerSession,
    alreadyAtRest: true
  })
  await ready.promise
  registerBoundPty(runtime, 'challenger', WORKSPACE, null, { tabId: TAB, leafId: LEAF })
  expect(
    await runtime.restartAgentPaneInPlace('challenger', { agent: 'claude', providerSession })
  ).toEqual({ ok: false, reason: 'busy' })
  created.resolve()
  expect(await restart).toMatchObject({ ok: true, ptyId: 'pty-replacement' })
  expect(write).not.toHaveBeenCalled()
  expect(stopAndWait).toHaveBeenCalledTimes(1)
  expect(stopAndWait).toHaveBeenCalledWith(RUNNING)
  expect(createSpy).toHaveBeenCalledTimes(1)
  expect(createSpy.mock.calls[0][3].historySeed).toMatchObject({
    data: 'PRIOR-OUTPUT-MARKER\r\n',
    cols: 80,
    rows: 24
  })
  expect(spawnCalls).toHaveLength(0)
})

it('refuses busy after 5 s when the buffer snapshot stalls without stopping or claiming create', async () => {
  vi.useFakeTimers()
  try {
    const { runtime } = runtimeWithSavedLayout(RUNNING, [{ ...savedTab, ptyId: RUNNING }])
    const stopAndWait = vi.fn(async () => true)
    const claimStablePaneCreate = vi.fn(() => () => {})
    const snapshotStarted = Promise.withResolvers<void>()
    runtime.setPtyController({
      write: () => true,
      kill: () => true,
      stopAndWait,
      claimStablePaneCreate,
      serializeProviderBuffer: () => {
        snapshotStarted.resolve()
        return new Promise(() => {})
      },
      getForegroundProcess: async () => 'claude'
    })

    const pending = runtime.restartAgentPaneInPlace(RUNNING, {
      agent: 'claude',
      providerSession
    })
    await snapshotStarted.promise
    await vi.advanceTimersByTimeAsync(5_000)
    const result = await pending

    expect(result).toEqual({ ok: false, reason: 'busy' })
    expect(stopAndWait).not.toHaveBeenCalled()
    expect(claimStablePaneCreate).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})
