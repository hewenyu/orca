import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
})
