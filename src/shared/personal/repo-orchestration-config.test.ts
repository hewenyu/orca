import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS } from './agent-slots'
import {
  REPO_ORCHESTRATION_SCHEMA_VERSION,
  bumpRepoOrchestrationRevision,
  createStarterRepoOrchestrationConfig,
  parseRepoOrchestrationConfig,
  validateRepoConfigAgainstSlots
} from './repo-orchestration-config'

describe('repo-local .orca/orchestration.json schema', () => {
  it('generates a valid starter config from default agent slots and increments revisions cleanly', () => {
    const starter = createStarterRepoOrchestrationConfig(
      DEFAULT_AGENT_SLOTS,
      '2026-12-21T00:00:00.000Z'
    )
    expect(starter.schemaVersion).toBe(REPO_ORCHESTRATION_SCHEMA_VERSION)
    expect(starter.revision).toBe(1)
    expect(starter.dictatorSlotId).toBe('agy-dictator')
    expect(starter.workerBindings.map((b) => b.slotId)).toEqual([
      'claude-executor',
      'codex-auditor'
    ])

    const updated = bumpRepoOrchestrationRevision(
      starter,
      {
        dictatorSlotId: starter.dictatorSlotId,
        workerBindings: starter.workerBindings,
        workflow: starter.workflow
      },
      '2026-12-21T01:00:00.000Z'
    )
    expect(updated.revision).toBe(2)
  })

  it('allows the same harness/model slot to back both Layer 1 Dictator and independent Layer 2 worker roles', () => {
    const config = parseRepoOrchestrationConfig({
      schemaVersion: 1,
      revision: 1,
      updatedAt: '2026-12-21T00:00:00.000Z',
      dictatorSlotId: 'agy-dictator',
      workerBindings: [
        {
          roleId: 'aesthetic-reviewer',
          slotId: 'agy-dictator',
          responsibility: 'Review visual polish as an isolated Layer 2 agy instance'
        }
      ],
      workflow: [
        {
          stepId: 'step-1',
          title: 'Aesthetic Review',
          roleId: 'aesthetic-reviewer',
          objective: 'Launch independent Layer 2 agy instance for UI critique',
          dictatorAcceptanceCriteria: 'Actionable visual review delivered'
        }
      ]
    })
    expect(config.dictatorSlotId).toBe('agy-dictator')
    expect(config.workerBindings[0].slotId).toBe('agy-dictator')
  })

  it('generates a valid single-slot starter config that passes roster validation via same-harness multi-instance', () => {
    const soloSlots = [
      {
        id: 'solo-agy',
        name: 'Solo AGY',
        harness: 'agy' as const,
        preferenceNote: 'Acts as dictator and spawns independent Layer 2 agy instances.',
        isDictator: true
      }
    ]
    const starter = createStarterRepoOrchestrationConfig(soloSlots, '2026-12-21T00:00:00.000Z')
    expect(starter.dictatorSlotId).toBe('solo-agy')
    expect(starter.workerBindings).toHaveLength(1)
    expect(starter.workerBindings[0].slotId).toBe('solo-agy')
    expect(validateRepoConfigAgainstSlots(starter, soloSlots)).toEqual([])
  })

  it('rejects workflow steps referencing unknown Layer 2 roleIds or duplicate IDs', () => {
    expect(() =>
      parseRepoOrchestrationConfig({
        schemaVersion: 1,
        revision: 1,
        updatedAt: '2026-12-21T00:00:00.000Z',
        dictatorSlotId: 'agy-dictator',
        workerBindings: [{ roleId: 'builder', slotId: 'claude-executor', responsibility: 'Build' }],
        workflow: [
          {
            stepId: 'step-1',
            title: 'Audit',
            roleId: 'missing-role',
            objective: 'Audit',
            dictatorAcceptanceCriteria: 'Pass'
          }
        ]
      })
    ).toThrow(/unknown Layer 2 roleId/)
  })
})
