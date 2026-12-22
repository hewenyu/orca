import { describe, expect, it } from 'vitest'
import {
  NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS,
  NESTED_WORKER_MAX_DEPTH_DEFAULT,
  STRICT_TWO_LAYER_MAX_DEPTH,
  migrateNestedWorkerMaxDepthDefault,
  nestedWorkerDepthExceededMessage,
  resolveNestedWorkerMaxDepth
} from '../workers/nested-worker-depth'
import {
  TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
  evaluateTwoLayerReplyPolicy,
  evaluateTwoLayerSendPolicy,
  type Layer2WorkerContext
} from './two-layer-topology-policy'

const WORKER: Layer2WorkerContext = {
  dispatchId: 'ctx_worker_1',
  runId: 'run_dictator',
  depth: 1,
  owningCoordinatorAddresses: ['run:run_dictator', 'term_dictator', 'orca-session:session-dictator']
}

describe('strict two-layer topology invariants', () => {
  it('hard-locks nested worker max depth to 1 regardless of settings or migrations', () => {
    expect(STRICT_TWO_LAYER_MAX_DEPTH).toBe(1)
    expect(NESTED_WORKER_MAX_DEPTH_DEFAULT).toBe(1)
    expect(resolveNestedWorkerMaxDepth(undefined)).toBe(1)
    expect(resolveNestedWorkerMaxDepth({ nestedWorkerMaxDepth: 4 })).toBe(1)
    expect(resolveNestedWorkerMaxDepth({ nestedWorkerMaxDepth: 99 })).toBe(1)
    expect(migrateNestedWorkerMaxDepthDefault({ nestedWorkerMaxDepth: 4 })).toEqual({
      nestedWorkerMaxDepth: 1,
      nestedWorkerMaxDepthDefaultedToFour: true
    })
  })

  it('explains that Orca-layer Layer 3 workers are blocked while harness-native internal subagents remain allowed', () => {
    const message = nestedWorkerDepthExceededMessage(2, STRICT_TWO_LAYER_MAX_DEPTH)
    expect(message).toContain('Orca-layer Layer 3 sub-workers')
    expect(message).toContain("harness's own native internal subagents")
    expect(NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS.join(' ')).toContain(
      'Orca-layer Layer 3 workers'
    )
    expect(NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS.join(' ')).toContain(
      'native internal subagents remain allowed'
    )
  })

  it('allows Layer 1 Dictator (no active Layer 2 dispatch) to address Layer 2 workers and groups', () => {
    expect(evaluateTwoLayerSendPolicy({ senderWorker: null, to: 'dispatch:ctx_worker_1' })).toEqual(
      { allowed: true }
    )
    expect(evaluateTwoLayerSendPolicy({ senderWorker: null, to: '@all' })).toEqual({
      allowed: true
    })
  })

  it('allows Layer 2 workers to report directly to their owning Layer 1 Dictator', () => {
    expect(evaluateTwoLayerSendPolicy({ senderWorker: WORKER, to: 'run:run_dictator' })).toEqual({
      allowed: true
    })
    expect(evaluateTwoLayerSendPolicy({ senderWorker: WORKER, to: 'term_dictator' })).toEqual({
      allowed: true
    })
    expect(
      evaluateTwoLayerSendPolicy({ senderWorker: WORKER, to: 'orca-session:session-dictator' })
    ).toEqual({ allowed: true })
  })

  it('forbids Layer 2 workers from messaging sibling workers, groups, bots, other runs, or bare peers', () => {
    for (const forbidden of [
      'dispatch:ctx_worker_2',
      'dispatch:ctx_worker_1',
      '@all',
      '@idle',
      '@worktree:wt_1',
      'bot:bot_1',
      'item:42',
      'run:run_other',
      'term_sibling_worker',
      'orca-session:session-sibling'
    ]) {
      const decision = evaluateTwoLayerSendPolicy({ senderWorker: WORKER, to: forbidden })
      expect(decision.allowed, `expected "${forbidden}" to be refused`).toBe(false)
      if (!decision.allowed) {
        expect(decision.code).toBe(TWO_LAYER_TOPOLOGY_VIOLATION_CODE)
      }
    }
  })

  it('allows Layer 2 worker replies only to owning Layer 1 Dictator messages and refuses peer replies', () => {
    expect(
      evaluateTwoLayerReplyPolicy({
        senderWorker: WORKER,
        originalRunId: 'run_dictator',
        originalFromAgent: 'term_dictator'
      })
    ).toEqual({ allowed: true })

    expect(
      evaluateTwoLayerReplyPolicy({
        senderWorker: WORKER,
        originalRunId: 'run_dictator',
        originalFromAgent: 'dispatch:ctx_worker_2'
      })
    ).toMatchObject({ allowed: false, code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE })

    expect(
      evaluateTwoLayerReplyPolicy({
        senderWorker: WORKER,
        originalRunId: 'run_dictator',
        originalFromAgent: 'term_sibling'
      })
    ).toMatchObject({ allowed: false, code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE })

    expect(
      evaluateTwoLayerReplyPolicy({
        senderWorker: WORKER,
        originalRunId: 'run_other',
        originalFromAgent: 'term_dictator'
      })
    ).toMatchObject({ allowed: false, code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE })
  })
})
