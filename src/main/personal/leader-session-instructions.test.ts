import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS } from '../../shared/personal/agent-slots'
import { resolveEffectiveOrchestrationRoster } from '../../shared/personal/repo-orchestration-config'
import { resolveLeaderSessionInstructions } from './leader-session-instructions'
import { PersonalOrchestrationService } from './personal-orchestration-service'
import { resolveWorkerStartSlotOverrides } from './worker-slot-launch'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sunshine-leader-ctx-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Automatic Leader context injection & worker slot launch resolution', () => {
  it('injects Leader context into Layer 1 git-worktree and folder sessions using project override when present and global default otherwise', () => {
    const repoPath = makeTempDir()
    const folderPath = makeTempDir()
    const service = new PersonalOrchestrationService()
    service.saveRepoSlots(
      repoPath,
      {
        slots: [
          {
            id: 'agy-boss',
            name: '项目 Leader',
            harness: 'agy',
            role: 'leader',
            responsibilities: '统筹本项目'
          },
          {
            id: 'claude-fe',
            name: '前端开发员工',
            harness: 'claude',
            role: 'worker',
            launchConfig: { model: 'sonnet' },
            responsibilities: '负责前端组件与交互'
          }
        ]
      },
      DEFAULT_AGENT_SLOTS
    )

    const store = {
      getRepo: (repoId: string) => (repoId === 'repo-1' ? { path: repoPath } : undefined),
      getFolderWorkspaces: () => [{ id: 'folder-1', folderPath }],
      getSettings: () => ({ personalAgentSlots: [...DEFAULT_AGENT_SLOTS] })
    }

    const gitLeaderInstructions = resolveLeaderSessionInstructions({
      record: {
        sessionId: 'sess-leader-git',
        location: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: 'repo-1::/tmp/wt-1',
          workspaceKind: 'git-worktree'
        }
      },
      launchDirectory: '/tmp/wt-1',
      baseInstructions: 'Existing instructions',
      isLayer2Worker: false,
      isBotHome: false,
      isReadOnly: false,
      store,
      orchestrationService: service
    })
    expect(gitLeaderInstructions).toContain('Existing instructions')
    expect(gitLeaderInstructions).toContain('项目专属配置')
    expect(gitLeaderInstructions).toContain('claude-fe')
    expect(gitLeaderInstructions).toContain('--model sonnet')
    expect(gitLeaderInstructions).toContain('负责前端组件与交互')

    const folderLeaderInstructions = resolveLeaderSessionInstructions({
      record: {
        sessionId: 'sess-leader-folder',
        location: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: 'folder:folder-1',
          workspaceKind: 'folder'
        }
      },
      launchDirectory: folderPath,
      baseInstructions: null,
      isLayer2Worker: false,
      isBotHome: false,
      isReadOnly: false,
      store,
      orchestrationService: service
    })
    expect(folderLeaderInstructions).toContain('全局默认团队配置')
    expect(folderLeaderInstructions).toContain('claude-engineer')
    expect(folderLeaderInstructions).toContain('codex-auditor')
  })

  it('never injects Leader context into Layer 2 workers, bot homes, or read-only sessions', () => {
    const repoPath = makeTempDir()
    const service = new PersonalOrchestrationService()
    const store = {
      getRepo: () => ({ path: repoPath }),
      getSettings: () => ({ personalAgentSlots: [...DEFAULT_AGENT_SLOTS] })
    }
    const baseRecord = {
      sessionId: 'sess-worker',
      location: {
        executionHostId: 'local' as const,
        wslDistro: null,
        workspaceId: 'repo-1::/tmp/wt-1',
        workspaceKind: 'git-worktree' as const
      }
    }

    expect(
      resolveLeaderSessionInstructions({
        record: baseRecord,
        launchDirectory: repoPath,
        baseInstructions: null,
        isLayer2Worker: true,
        isBotHome: false,
        isReadOnly: false,
        store,
        orchestrationService: service
      })
    ).toBeNull()

    expect(
      resolveLeaderSessionInstructions({
        record: baseRecord,
        launchDirectory: repoPath,
        baseInstructions: 'bot-preamble',
        isLayer2Worker: false,
        isBotHome: true,
        isReadOnly: false,
        store,
        orchestrationService: service
      })
    ).toBe('bot-preamble')

    expect(
      resolveLeaderSessionInstructions({
        record: baseRecord,
        launchDirectory: repoPath,
        baseInstructions: null,
        isLayer2Worker: false,
        isBotHome: false,
        isReadOnly: true,
        store,
        orchestrationService: service
      })
    ).toBeNull()
  })

  it('resolves worker start agent and optional model from explicit slotId without colliding when slotId is omitted', () => {
    const roster = resolveEffectiveOrchestrationRoster(null, [
      {
        id: 'agy-leader',
        name: 'Leader',
        harness: 'agy',
        role: 'leader',
        responsibilities: 'Lead'
      },
      {
        id: 'claude-fast',
        name: 'Claude Fast',
        harness: 'claude',
        role: 'worker',
        launchConfig: { model: 'sonnet' },
        responsibilities: 'Fast implementation'
      },
      {
        id: 'claude-default',
        name: 'Claude Default',
        harness: 'claude',
        role: 'worker',
        responsibilities: 'Default model worker'
      }
    ])

    // Explicit slotId with configured model -> fills agent and model.
    expect(resolveWorkerStartSlotOverrides(roster, { slotId: 'claude-fast' })).toEqual({
      agent: 'claude',
      model: 'sonnet'
    })

    // Explicit model overrides slot's configured model.
    expect(
      resolveWorkerStartSlotOverrides(roster, { slotId: 'claude-fast', model: 'opus' })
    ).toEqual({
      agent: 'claude',
      model: 'opus'
    })

    // Slot without model -> omits model so harness uses its default model.
    expect(resolveWorkerStartSlotOverrides(roster, { slotId: 'claude-default' })).toEqual({
      agent: 'claude'
    })

    // Without slotId -> never auto-applies a slot model (prevents same-harness collision).
    expect(resolveWorkerStartSlotOverrides(roster, { agent: 'claude' })).toEqual({
      agent: 'claude'
    })

    // Unknown slotId -> rejects explicitly.
    expect(() => resolveWorkerStartSlotOverrides(roster, { slotId: 'unknown-slot' })).toThrow(
      /Unknown Sunshine Agent Slot/
    )
  })
})
