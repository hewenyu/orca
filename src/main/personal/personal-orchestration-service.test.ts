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
import { DEFAULT_AGENT_SLOTS } from '../../shared/personal/agent-slots'
import {
  PersonalOrchestrationService,
  resolveRepoOrchestrationConfigPath
} from './personal-orchestration-service'

const tempDirs: string[] = []

function makeTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-personal-repo-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('PersonalOrchestrationService (.orca/ persistence and handoff hot-reload)', () => {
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
    const saved = service.saveRepoConfig(
      repo,
      {
        dictatorSlotId: initial.config!.dictatorSlotId,
        workerBindings: initial.config!.workerBindings,
        workflow: [
          ...initial.config!.workflow,
          {
            stepId: 'final-polish',
            title: '最终收口验证',
            roleId: 'implementer',
            objective: '运行治理门禁与最终验收检查',
            dictatorAcceptanceCriteria: '全部检查项为绿'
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
    expect(onDisk.revision).toBe(2)
    expect(onDisk.workflow).toHaveLength(3)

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
    expect(() => service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)).toThrow(
      /Refusing to overwrite malformed/
    )
  })

  it('rejects contradictory global dictator changes, preserves pendingHotReload on duplicate dispatch registration, and tracks real worker lifecycle', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    const initial = service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)

    const switchedSlots = DEFAULT_AGENT_SLOTS.map((slot) => ({
      ...slot,
      isDictator: slot.id === 'claude-executor'
    }))
    expect(() => service.startDevRun(repo, 'run_bad', switchedSlots)).toThrow(
      /mismatched Agent Slots/
    )

    service.startDevRun(repo, 'run_live', DEFAULT_AGENT_SLOTS)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_live_1')).toBe(true)

    service.saveRepoConfig(
      repo,
      {
        dictatorSlotId: initial.config!.dictatorSlotId,
        workerBindings: initial.config!.workerBindings,
        workflow: initial.config!.workflow
      },
      DEFAULT_AGENT_SLOTS
    )
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_live_1')).toBe(true)
    const mid = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(mid.state.activeDevRun?.appliedRevision).toBe(1)
    expect(mid.state.pendingHotReload).toBe(true)

    expect(service.cancelInFlightBaton('ctx_live_1')).toBe(true)
    const afterCancel = service.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
    expect(afterCancel.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
    expect(afterCancel.state.activeDevRun?.appliedRevision).toBe(2)
    expect(afterCancel.state.activeDevRun?.currentStepIndex).toBe(0)
  })

  it('supports concurrent same-harness Layer 2 instances and activates hot-reload when the in-flight wave drains', () => {
    const repo = makeTempRepo()
    const service = new PersonalOrchestrationService()
    const initial = service.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
    service.startDevRun(repo, 'run_parallel', DEFAULT_AGENT_SLOTS)

    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_agy_aesthetic')).toBe(true)
    expect(service.recordBatonDispatchedIfActive(repo, 'ctx_codex_audit')).toBe(true)

    service.saveRepoConfig(
      repo,
      {
        dictatorSlotId: initial.config!.dictatorSlotId,
        workerBindings: [
          ...initial.config!.workerBindings,
          {
            roleId: 'aesthetic-agy',
            slotId: initial.config!.dictatorSlotId,
            responsibility: 'Independent Layer 2 agy instance for UI aesthetic review'
          }
        ],
        workflow: initial.config!.workflow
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

    service.saveRepoConfig(
      repo,
      {
        dictatorSlotId: initial.config!.dictatorSlotId,
        workerBindings: initial.config!.workerBindings,
        workflow: initial.config!.workflow
      },
      DEFAULT_AGENT_SLOTS
    )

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
    service.saveRepoConfig(
      repo,
      {
        dictatorSlotId: initial.config!.dictatorSlotId,
        workerBindings: initial.config!.workerBindings,
        workflow: initial.config!.workflow
      },
      DEFAULT_AGENT_SLOTS
    )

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
