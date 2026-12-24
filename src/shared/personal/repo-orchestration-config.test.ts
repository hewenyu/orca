import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS, setLeaderSlot, upsertAgentSlot } from './agent-slots'
import {
  REPO_ORCHESTRATION_SCHEMA_VERSION,
  bumpRepoOrchestrationRevision,
  createDefaultRepoOrchestrationConfig,
  formatOrchestrationRosterForLeader,
  parseRepoOrchestrationConfig,
  resolveEffectiveOrchestrationRoster,
  resolveProjectDefaultLeaderLaunch,
  validateRepoConfigAgainstSlots
} from './repo-orchestration-config'

describe('repo-local .orca/orchestration.json v2 schema and global fallback precedence', () => {
  it('creates a self-contained v2 project override cloning global slots and bumps revisions cleanly', () => {
    const starter = createDefaultRepoOrchestrationConfig(
      DEFAULT_AGENT_SLOTS,
      '2026-12-23T00:00:00.000Z'
    )
    expect(starter.schemaVersion).toBe(REPO_ORCHESTRATION_SCHEMA_VERSION)
    expect(starter.revision).toBe(1)
    expect(starter.slots.map((s) => s.id)).toEqual([
      'agy-leader',
      'claude-engineer',
      'codex-auditor'
    ])
    expect(starter.workflow).toBeUndefined()

    const updated = bumpRepoOrchestrationRevision(
      starter,
      {
        slots: setLeaderSlot(starter.slots, 'claude-engineer')
      },
      '2026-12-23T01:00:00.000Z'
    )
    expect(updated.revision).toBe(2)
    expect(updated.slots.find((s) => s.role === 'leader')?.id).toBe('claude-engineer')
  })

  it('upgrades legacy schemaVersion 1 configs into v2 in memory, including same-harness multi-instance bindings', () => {
    const upgraded = parseRepoOrchestrationConfig(
      {
        schemaVersion: 1,
        revision: 4,
        updatedAt: '2026-12-21T00:00:00.000Z',
        dictatorSlotId: 'agy-dictator',
        workerBindings: [
          {
            roleId: 'implementer',
            slotId: 'claude-executor',
            responsibility: 'Build vertical slices'
          },
          {
            roleId: 'aesthetic-reviewer',
            slotId: 'agy-dictator',
            responsibility: 'Review visual polish as an isolated Layer 2 agy instance'
          }
        ],
        workflow: [
          {
            stepId: 'step-1',
            title: 'Implement',
            roleId: 'implementer',
            objective: 'Ship slice',
            dictatorAcceptanceCriteria: 'Tests green'
          },
          {
            stepId: 'step-2',
            title: 'Aesthetic Review',
            roleId: 'aesthetic-reviewer',
            objective: 'Critique UI',
            dictatorAcceptanceCriteria: 'Actionable visual review delivered'
          }
        ]
      },
      DEFAULT_AGENT_SLOTS
    )

    expect(upgraded.schemaVersion).toBe(2)
    expect(upgraded.revision).toBe(4)
    expect(upgraded.slots.filter((s) => s.role === 'leader').map((s) => s.id)).toEqual([
      'agy-dictator'
    ])
    expect(upgraded.slots.filter((s) => s.role === 'worker')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'claude-executor',
          harness: 'claude',
          responsibilities: 'Build vertical slices'
        }),
        expect.objectContaining({
          id: 'aesthetic-reviewer',
          harness: 'agy',
          responsibilities: 'Review visual polish as an isolated Layer 2 agy instance'
        })
      ])
    )
    expect(upgraded.workflow?.[0]?.slotId).toBe('claude-executor')
    expect(upgraded.workflow?.[1]?.slotId).toBe('aesthetic-reviewer')
  })

  it('resolves project override with full precedence over global default and falls back seamlessly when project config is null', () => {
    const globalFallback = resolveEffectiveOrchestrationRoster(null, DEFAULT_AGENT_SLOTS)
    expect(globalFallback.source).toBe('global')
    expect(globalFallback.leader.id).toBe('agy-leader')
    expect(globalFallback.workers.map((w) => w.id)).toEqual(['claude-engineer', 'codex-auditor'])
    expect(resolveProjectDefaultLeaderLaunch(globalFallback)).toEqual({
      source: 'global',
      slotId: 'agy-leader',
      name: '项目 Leader',
      harness: 'agy',
      agent: 'antigravity'
    })

    const projectConfig = parseRepoOrchestrationConfig({
      schemaVersion: 2,
      revision: 2,
      updatedAt: '2026-12-23T02:00:00.000Z',
      slots: [
        {
          id: 'claude-boss',
          name: 'Claude 项目负责人',
          harness: 'claude',
          role: 'leader',
          launchConfig: { model: 'opus', effort: 'high' },
          responsibilities: '统筹本项目重构'
        },
        {
          id: 'codex-worker',
          name: 'Codex 专项员工',
          harness: 'codex',
          role: 'worker',
          launchConfig: { effort: 'xhigh' },
          responsibilities: '负责自动化测试与审计'
        }
      ]
    })

    expect(validateRepoConfigAgainstSlots(projectConfig, DEFAULT_AGENT_SLOTS)).toEqual([])
    const effectiveProject = resolveEffectiveOrchestrationRoster(projectConfig, DEFAULT_AGENT_SLOTS)
    expect(effectiveProject.source).toBe('project')
    expect(effectiveProject.leader.id).toBe('claude-boss')
    expect(effectiveProject.workers.map((w) => w.id)).toEqual(['codex-worker'])
    expect(resolveProjectDefaultLeaderLaunch(effectiveProject)).toEqual({
      source: 'project',
      slotId: 'claude-boss',
      name: 'Claude 项目负责人',
      harness: 'claude',
      agent: 'claude',
      model: 'opus',
      effort: 'high'
    })

    const brief = formatOrchestrationRosterForLeader(effectiveProject)
    expect(brief).toContain('项目专属配置')
    expect(brief).toContain('claude-boss')
    expect(brief).toContain('codex-worker')
    expect(brief).toContain('，思考强度: `high`')
    expect(brief).toContain('--agent codex --effort xhigh')
    expect(brief).toContain('负责自动化测试与审计')
  })

  it('rejects legacy v1 workflow steps referencing unknown roleIds and flags v2 workflow steps referencing missing project slotIds', () => {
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

    const badV2 = parseRepoOrchestrationConfig({
      schemaVersion: 2,
      revision: 1,
      updatedAt: '2026-12-23T00:00:00.000Z',
      slots: upsertAgentSlot(DEFAULT_AGENT_SLOTS, DEFAULT_AGENT_SLOTS[0]),
      workflow: [
        {
          stepId: 'step-1',
          title: 'Build',
          slotId: 'non-existent-slot',
          objective: 'Ship feature'
        }
      ]
    })
    expect(validateRepoConfigAgainstSlots(badV2)).toEqual([
      'Workflow step "step-1" references missing project Agent Slot "non-existent-slot".'
    ])
  })
})
