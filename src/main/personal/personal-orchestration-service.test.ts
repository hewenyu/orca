import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS, setLeaderSlot } from '../../shared/personal/agent-slots'
import {
  PersonalOrchestrationService,
  resolveRepoOrchestrationConfigPath
} from './personal-orchestration-service'

const tempDirs: string[] = []

function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sunshine-repo-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('PersonalOrchestrationService (v2 project override, global fallback, and handoff hot-reload)', () => {
  it('falls back seamlessly to global default when .orca/orchestration.json is absent and allows starting Dev Mode immediately', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()

    const initial = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(initial.config).toBeNull()
    expect(initial.hasProjectOverride).toBe(false)
    expect(initial.effectiveRoster.source).toBe('global')
    expect(initial.effectiveRoster.leader.id).toBe('agy-leader')
    expect(initial.leaderPrompt).toContain('全局默认团队配置')
    expect(initial.dictatorPrompt).toBe(initial.leaderPrompt)

    const dev = service.startDevRun(repo, 'run_global_dev', DEFAULT_AGENT_SLOTS)
    expect(dev.state.mode).toBe('dev')
    expect(dev.state.activeDevRun?.runId).toBe('run_global_dev')
    expect(dev.state.activeDevRun?.appliedRevision).toBe(0)
  })

  it('persists v2 project override via saveRepoSlots, overrides global Leader cleanly, and resets back to global fallback via resetRepoConfig', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()

    const saved = service.saveRepoSlots(
      repo,
      {
        slots: [
          {
            id: 'claude-project-lead',
            name: 'Claude 项目负责人',
            harness: 'claude',
            role: 'leader',
            launchConfig: { model: 'opus' },
            responsibilities: '负责本项目架构与派单'
          },
          {
            id: 'codex-qa',
            name: 'Codex 测试审计员工',
            harness: 'codex',
            role: 'worker',
            responsibilities: '负责只读审计与测试'
          }
        ]
      },
      DEFAULT_AGENT_SLOTS
    )

    expect(existsSync(resolveRepoOrchestrationConfigPath(repo))).toBe(true)
    expect(saved.hasProjectOverride).toBe(true)
    expect(saved.config?.schemaVersion).toBe(2)
    expect(saved.config?.revision).toBe(1)
    expect(saved.effectiveRoster.source).toBe('project')
    expect(saved.effectiveRoster.leader.id).toBe('claude-project-lead')
    expect(saved.effectiveRoster.leader.launchConfig?.model).toBe('opus')
    expect(saved.rosterIssues).toEqual([])

    // Changing global Leader does NOT break or conflict with the project override.
    const switchedGlobal = setLeaderSlot(DEFAULT_AGENT_SLOTS, 'codex-auditor')
    const devWithOverride = service.startDevRun(repo, 'run_override', switchedGlobal)
    expect(devWithOverride.effectiveRoster.source).toBe('project')
    expect(devWithOverride.effectiveRoster.leader.id).toBe('claude-project-lead')

    // Resetting project config removes .orca/orchestration.json and falls back to current global Leader.
    const reset = service.resetRepoConfig(repo, switchedGlobal)
    expect(existsSync(resolveRepoOrchestrationConfigPath(repo))).toBe(false)
    expect(reset.hasProjectOverride).toBe(false)
    expect(reset.config).toBeNull()
    expect(reset.effectiveRoster.source).toBe('global')
    expect(reset.effectiveRoster.leader.id).toBe('codex-auditor')
  })

  it('reads legacy schemaVersion 1 .orca/orchestration.json and upgrades it transparently', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    const configPath = resolveRepoOrchestrationConfigPath(repo)
    mkdirSync(join(repo, '.orca'), { recursive: true })
    writeFileSync(
      configPath,
      JSON.stringify(
        {
          schemaVersion: 1,
          revision: 3,
          updatedAt: '2026-12-21T00:00:00.000Z',
          dictatorSlotId: 'agy-dictator',
          workerBindings: [
            {
              roleId: 'implementer',
              slotId: 'claude-executor',
              responsibility: 'Implement backend services'
            }
          ],
          workflow: [
            {
              stepId: 'build',
              title: 'Build',
              roleId: 'implementer',
              objective: 'Implement',
              dictatorAcceptanceCriteria: 'Done'
            }
          ]
        },
        null,
        2
      ),
      'utf8'
    )

    const snapshot = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(snapshot.parseError).toBeNull()
    expect(snapshot.hasProjectOverride).toBe(true)
    expect(snapshot.config?.schemaVersion).toBe(2)
    expect(snapshot.config?.revision).toBe(3)
    expect(snapshot.effectiveRoster.source).toBe('project')
    expect(snapshot.effectiveRoster.leader.id).toBe('agy-dictator')
    expect(snapshot.effectiveRoster.workers[0]?.id).toBe('claude-executor')
    expect(snapshot.effectiveRoster.workers[0]?.responsibilities).toBe('Implement backend services')
  })

  it('persists .orca/orchestration.json in the target repo and activates mid-run edits only on baton return', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()

    const initial = service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
    expect(existsSync(resolveRepoOrchestrationConfigPath(repo))).toBe(true)
    expect(initial.config?.revision).toBe(1)

    service.startDevRun(repo, 'run_dev_1', DEFAULT_AGENT_SLOTS)
    const dispatched = service.recordBatonDispatched(repo, 'ctx_worker_1', 0, DEFAULT_AGENT_SLOTS)
    expect(dispatched.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_worker_1'])
    expect(dispatched.state.activeDevRun?.appliedRevision).toBe(1)

    service.setMode(repo, 'create', DEFAULT_AGENT_SLOTS)
    const saved = service.saveRepoSlots(
      repo,
      {
        slots: initial.config!.slots,
        workflow: [
          {
            stepId: 'final-polish',
            title: '最终收口验证',
            slotId: 'claude-engineer',
            objective: '运行治理门禁与最终验收检查',
            acceptanceCriteria: '全部检查项为绿'
          }
        ]
      },
      DEFAULT_AGENT_SLOTS
    )
    expect(saved.config?.revision).toBe(2)
    expect(saved.state.activeDevRun?.appliedRevision).toBe(1)
    expect(saved.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_worker_1'])
    expect(saved.state.pendingHotReload).toBe(true)

    const onDisk = JSON.parse(readFileSync(resolveRepoOrchestrationConfigPath(repo), 'utf8'))
    expect(onDisk.schemaVersion).toBe(2)
    expect(onDisk.revision).toBe(2)
    expect(onDisk.workflow).toHaveLength(1)

    const returned = service.notifyWorkerBatonReturned('ctx_worker_1')
    expect(returned).toEqual({ repoPath: saved.repoPath, hotReloadedToRevision: 2 })

    const afterReturn = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(afterReturn.state.activeDevRun?.appliedRevision).toBe(2)
    expect(afterReturn.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
    expect(afterReturn.state.activeDevRun?.awaitingDictatorReview).toBe(true)
    expect(afterReturn.state.pendingHotReload).toBe(false)
  })

  it('surfaces parseError gracefully when .orca/orchestration.json is malformed', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
    writeFileSync(resolveRepoOrchestrationConfigPath(repo), '{ invalid json', 'utf8')

    const snapshot = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(snapshot.config).toBeNull()
    expect(snapshot.parseError).toBeTruthy()
    expect(snapshot.effectiveRoster.source).toBe('global')
    expect(() => service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)).toThrow(
      /Refusing to overwrite malformed/
    )
    expect(() => service.startDevRun(repo, 'run_bad', DEFAULT_AGENT_SLOTS)).toThrow(
      /Invalid \.orca\/orchestration\.json/
    )
  })

  it('supports concurrent same-harness Layer 2 instances and activates hot-reload when the in-flight wave drains', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    const initial = service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
    service.startDevRun(repo, 'run_parallel', DEFAULT_AGENT_SLOTS)

    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_agy_aesthetic')).toBe(true)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_codex_audit')).toBe(true)

    service.saveRepoSlots(
      repo,
      {
        slots: [
          ...initial.config!.slots,
          {
            id: 'aesthetic-agy',
            name: '界面审美评审员工',
            harness: 'agy',
            role: 'worker',
            responsibilities: 'Independent Layer 2 agy instance for UI aesthetic review'
          }
        ]
      },
      DEFAULT_AGENT_SLOTS
    )

    const firstReturn = service.notifyWorkerBatonReturned('ctx_agy_aesthetic')
    expect(firstReturn.hotReloadedToRevision).toBeNull()
    expect(service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS).state.pendingHotReload).toBe(true)

    const secondReturn = service.notifyWorkerBatonReturned('ctx_codex_audit')
    expect(secondReturn.hotReloadedToRevision).toBe(2)
    const done = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(done.state.activeDevRun?.appliedRevision).toBe(2)
    expect(done.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
    expect(done.state.pendingHotReload).toBe(false)
  })

  it('canonicalizes symlinked repo paths via realpathSync across init, dispatch tracking, and baton return', () => {
    const repo = makeTempRepo()
    const linkParent = makeTempRepo()
    const symlinkRepo = join(linkParent, 'repo-alias')
    symlinkSync(repo, symlinkRepo, 'dir')
    const canonicalRepo = realpathSync.native(repo)
    const service = new PersonalOrchestrationService()

    const initial = service.initRepoConfig(symlinkRepo, DEFAULT_AGENT_SLOTS)
    expect(initial.repoPath).toBe(canonicalRepo)

    service.startDevRun(symlinkRepo, 'run_symlink', DEFAULT_AGENT_SLOTS)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_symlink_1')).toBe(true)

    service.saveRepoSlots(repo, { slots: initial.config!.slots }, DEFAULT_AGENT_SLOTS)

    const returned = service.notifyWorkerBatonReturned('ctx_symlink_1')
    expect(returned).toEqual({ repoPath: canonicalRepo, hotReloadedToRevision: 2 })
    const snapshot = service.getRepoSnapshot(symlinkRepo, DEFAULT_AGENT_SLOTS)
    expect(snapshot.repoPath).toBe(canonicalRepo)
    expect(snapshot.state.activeDevRun?.appliedRevision).toBe(2)
    expect(snapshot.state.pendingHotReload).toBe(false)
  })

  it('syncs external on-disk revision edits when cancelInFlightBaton drains the in-flight wave', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    const initial = service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
    service.startDevRun(repo, 'run_disk_sync', DEFAULT_AGENT_SLOTS)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_disk_1')).toBe(true)

    const configPath = resolveRepoOrchestrationConfigPath(repo)
    writeFileSync(
      configPath,
      `${JSON.stringify({ ...initial.config!, revision: 2 }, null, 2)}\n`,
      'utf8'
    )

    expect(service.cancelInFlightBaton('ctx_disk_1')).toBe(true)
    const afterCancel = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(afterCancel.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
    expect(afterCancel.state.activeDevRun?.appliedRevision).toBe(2)
    expect(afterCancel.state.latestConfigRevision).toBe(2)
    expect(afterCancel.state.pendingHotReload).toBe(false)
  })

  it('purges stale in-flight dispatch IDs when startDevRun overwrites an active dev run', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    const initial = service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
    service.startDevRun(repo, 'run_first', DEFAULT_AGENT_SLOTS)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_stale_1')).toBe(true)

    service.startDevRun(repo, 'run_second', DEFAULT_AGENT_SLOTS)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_fresh_1')).toBe(true)
    service.saveRepoSlots(repo, { slots: initial.config!.slots }, DEFAULT_AGENT_SLOTS)

    expect(service.notifyWorkerBatonReturned('ctx_stale_1')).toEqual({
      repoPath: null,
      hotReloadedToRevision: null
    })
    expect(service.cancelInFlightBaton('ctx_stale_1')).toBe(false)

    const mid = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(mid.state.activeDevRun?.runId).toBe('run_second')
    expect(mid.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual(['ctx_fresh_1'])
    expect(mid.state.activeDevRun?.appliedRevision).toBe(1)
    expect(mid.state.pendingHotReload).toBe(true)
  })

  it('preserves trailing spaces in repository folder names instead of writing to a sibling directory', () => {
    const parent = makeTempRepo()
    const siblingRepo = join(parent, 'workspace')
    const spacedRepo = join(parent, 'workspace ')
    mkdirSync(siblingRepo, { recursive: true })
    mkdirSync(spacedRepo, { recursive: true })

    const service = new PersonalOrchestrationService()
    const initialized = service.initRepoConfig(spacedRepo, DEFAULT_AGENT_SLOTS)
    expect(initialized.repoPath).toBe(realpathSync.native(spacedRepo))
    expect(existsSync(resolveRepoOrchestrationConfigPath(spacedRepo))).toBe(true)
    expect(existsSync(resolveRepoOrchestrationConfigPath(siblingRepo))).toBe(false)
  })
})
