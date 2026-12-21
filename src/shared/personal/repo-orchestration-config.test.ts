import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS } from './agent-slots'
import {
  REPO_ORCHESTRATION_SCHEMA_VERSION,
  bumpRepoOrchestrationRevision,
  createStarterRepoOrchestrationConfig,
  parseRepoOrchestrationConfig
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

  it('rejects binding a Layer 2 role to the Layer 1 dictator slot', () => {
    expect(() =>
      parseRepoOrchestrationConfig({
        schemaVersion: 1,
        revision: 1,
        updatedAt: '2026-12-21T00:00:00.000Z',
        dictatorSlotId: 'agy-dictator',
        workerBindings: [
          { roleId: 'builder', slotId: 'agy-dictator', responsibility: 'Self-bind' }
        ],
        workflow: [
          {
            stepId: 'step-1',
            title: 'Build',
            roleId: 'builder',
            objective: 'Build',
            dictatorAcceptanceCriteria: 'Pass'
          }
        ]
      })
    ).toThrow(/cannot bind to the Layer 1 Dictator/)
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
