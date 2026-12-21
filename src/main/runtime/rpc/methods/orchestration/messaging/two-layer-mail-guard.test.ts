import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../../../shared/orchestration/orchestration-runtime-capabilities'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId,
  type OrcaSessionId
} from '../../../../../../shared/agent-session/identity/orca-session-address'
import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../../shared/orchestration/topology/two-layer-topology-policy'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { RpcDispatcher } from '../../../dispatcher'
import { ORCHESTRATION_METHODS } from '../orchestration'
import { resolveLayer2WorkerCallerDispatch } from '../two-layer-caller-guard'
import { replyAccess } from './reply-access'
import { resolveAndEnforceTwoLayerSendPolicy } from './two-layer-mail-guard'

const DICTATOR_PANE = 'tab_dictator:11111111-1111-4111-8111-111111111111'
const WORKER_A_PANE = 'tab_worker_a:22222222-2222-4222-8222-222222222222'
const WORKER_B_PANE = 'tab_worker_b:33333333-3333-4333-8333-333333333333'
const DICTATOR_SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as OrcaSessionId
const WORKER_SESSION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' as OrcaSessionId

function expectOrchestrationErrorCode(fn: () => unknown, code: string): void {
  let caught: unknown
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(OrchestrationError)
  expect((caught as OrchestrationError).code).toBe(code)
}

describe('two-layer mail guard and topology wiring', () => {
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let dispatcher: RpcDispatcher

  const panes: Record<string, string> = {
    term_dictator: DICTATOR_PANE,
    term_worker_a: WORKER_A_PANE,
    term_worker_b: WORKER_B_PANE
  }

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime, 'getTerminalHandleForPaneKey').mockReturnValue(null)
    vi.spyOn(runtime, 'getLiveTerminalPaneKey').mockImplementation((h) => panes[h] ?? null)
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((h) => panes[h] ?? null)
    runtime.setOrchestrationDb(db)
    dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATION_METHODS })
  })

  afterEach(() => {
    db.close()
  })

  function seedRunAndWorkers() {
    expect(isOrcaSessionId(DICTATOR_SESSION)).toBe(true)
    expect(isOrcaSessionId(WORKER_SESSION)).toBe(true)
    const run = db.createRun({
      objective: 'Enforce strict two-layer topology',
      coordinatorHandle: 'term_dictator',
      coordinatorPaneKey: DICTATOR_PANE,
      coordinatorOrcaSessionId: DICTATOR_SESSION
    })
    const taskA = db.createTask({ runId: run.id, spec: 'Worker A task' })
    const taskB = db.createTask({ runId: run.id, spec: 'Worker B task' })
    const workerA = db.createDispatchContext({
      taskId: taskA.id,
      assigneeHandle: 'term_worker_a',
      assigneePaneKey: WORKER_A_PANE,
      processIncarnation: 'pty_a:inc_1',
      creator: { kind: 'terminal', handle: 'term_dictator', paneKey: DICTATOR_PANE },
      maxDepth: 1
    })
    const workerB = db.createDispatchContext({
      taskId: taskB.id,
      assigneeHandle: 'term_worker_b',
      assigneePaneKey: WORKER_B_PANE,
      processIncarnation: 'pty_b:inc_1',
      creator: { kind: 'terminal', handle: 'term_dictator', paneKey: DICTATOR_PANE },
      maxDepth: 1
    })
    return { run, workerA, workerB }
  }

  it('allows Layer 1 Dictator to send --to dispatch:<worker> (regression for target dispatchId bug)', async () => {
    const { workerA } = seedRunAndWorkers()

    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_dictator',
        senderPaneKey: DICTATOR_PANE,
        senderOrcaSessionId: DICTATOR_SESSION,
        to: `dispatch:${workerA.id}`
      })
    ).toBeUndefined()

    const response = await dispatcher.dispatch({
      id: 'send_dictator_to_worker',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_dictator_to_worker',
      method: 'orchestration.send',
      params: {
        from: 'term_dictator',
        to: `dispatch:${workerA.id}`,
        subject: 'Clarification',
        body: 'Proceed with step 2'
      }
    })
    expect(response).toMatchObject({ ok: true })
  })

  it('blocks active Layer 2 worker from messaging sibling or @all, but allows owning Dictator including orca_session_id:<id>', () => {
    const { run, workerA, workerB } = seedRunAndWorkers()

    expectOrchestrationErrorCode(
      () =>
        resolveAndEnforceTwoLayerSendPolicy(db, {
          senderAddress: 'term_worker_a',
          senderPaneKey: WORKER_A_PANE,
          senderProcessIncarnation: 'pty_a:inc_1',
          to: `dispatch:${workerB.id}`
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    expectOrchestrationErrorCode(
      () =>
        resolveAndEnforceTwoLayerSendPolicy(db, {
          senderAddress: 'term_worker_a',
          senderPaneKey: WORKER_A_PANE,
          senderProcessIncarnation: 'pty_a:inc_1',
          to: '@all'
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_worker_a',
        senderPaneKey: WORKER_A_PANE,
        senderProcessIncarnation: 'pty_a:inc_1',
        to: `run:${run.id}`
      })?.id
    ).toBe(workerA.id)

    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_worker_a',
        senderPaneKey: WORKER_A_PANE,
        senderProcessIncarnation: 'pty_a:inc_1',
        to: formatOrcaSessionAddress(DICTATOR_SESSION)
      })?.id
    ).toBe(workerA.id)

    // Structured-session Layer 2 worker is also enforced via assignee_orca_session_id.
    const sessionTask = db.createTask({ runId: run.id, spec: 'Structured worker task' })
    const sessionWorker = db.createDispatchContext({
      taskId: sessionTask.id,
      assigneeHandle: formatOrcaSessionAddress(WORKER_SESSION),
      creator: { kind: 'session', orcaSessionId: DICTATOR_SESSION },
      maxDepth: 1
    })
    expectOrchestrationErrorCode(
      () =>
        resolveAndEnforceTwoLayerSendPolicy(db, {
          senderAddress: formatOrcaSessionAddress(WORKER_SESSION),
          senderOrcaSessionId: WORKER_SESSION,
          to: `dispatch:${workerB.id}`
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )
    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: formatOrcaSessionAddress(WORKER_SESSION),
        senderOrcaSessionId: WORKER_SESSION,
        to: formatOrcaSessionAddress(DICTATOR_SESSION)
      })?.id
    ).toBe(sessionWorker.id)
  })

  it('exempts self-created bookkeeping dispatches while still catching older delegated worker dispatches', () => {
    const { run, workerA, workerB } = seedRunAndWorkers()
    const selfTask = db.createTask({ runId: run.id, spec: 'Dictator self bookkeeping' })
    db.createDispatchContext({
      taskId: selfTask.id,
      assigneeHandle: 'term_dictator',
      assigneePaneKey: DICTATOR_PANE,
      creator: { kind: 'terminal', handle: 'term_dictator', paneKey: DICTATOR_PANE },
      maxDepth: 1
    })

    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_dictator',
        senderPaneKey: DICTATOR_PANE,
        to: `dispatch:${workerB.id}`
      })
    ).toBeUndefined()

    // Settled delegated worker cannot mask itself with a newer self-created bookkeeping dispatch.
    db.completeDispatch(workerA.id)
    const maskingTask = db.createTask({ runId: run.id, spec: 'Worker self bookkeeping' })
    db.createDispatchContext({
      taskId: maskingTask.id,
      assigneeHandle: 'term_worker_a',
      assigneePaneKey: WORKER_A_PANE,
      processIncarnation: 'pty_a:inc_1',
      creator: { kind: 'terminal', handle: 'term_worker_a', paneKey: WORKER_A_PANE },
      maxDepth: 1
    })
    expectOrchestrationErrorCode(
      () =>
        resolveAndEnforceTwoLayerSendPolicy(db, {
          senderAddress: 'term_worker_a',
          senderPaneKey: WORKER_A_PANE,
          senderProcessIncarnation: 'pty_a:inc_1',
          to: `dispatch:${workerB.id}`
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )
  })

  it('still blocks settled Layer 2 worker after worker_done unless processIncarnation changed (recycled pane, active or settled)', () => {
    const { workerA, workerB } = seedRunAndWorkers()

    // Active pane reuse: a new PTY process on the same pane with a different incarnation is not the prior worker.
    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_worker_a',
        senderPaneKey: WORKER_A_PANE,
        senderProcessIncarnation: 'pty_a:inc_2_recycled_while_active',
        to: `dispatch:${workerB.id}`
      })
    ).toBeUndefined()

    db.completeDispatch(workerA.id)

    expectOrchestrationErrorCode(
      () =>
        resolveAndEnforceTwoLayerSendPolicy(db, {
          senderAddress: 'term_worker_a',
          senderPaneKey: WORKER_A_PANE,
          senderProcessIncarnation: 'pty_a:inc_1',
          to: `dispatch:${workerB.id}`
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    expectOrchestrationErrorCode(
      () =>
        resolveAndEnforceTwoLayerSendPolicy(db, {
          senderAddress: 'term_worker_a',
          senderPaneKey: WORKER_A_PANE,
          to: `dispatch:${workerB.id}`
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    expect(
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_worker_a',
        senderPaneKey: WORKER_A_PANE,
        senderProcessIncarnation: 'pty_a:inc_2_recycled',
        to: `dispatch:${workerB.id}`
      })
    ).toBeUndefined()
  })

  it('enforces plain-mail reply policy for active, post-worker_done, and omitted-from attested workers', () => {
    const { run, workerA } = seedRunAndWorkers()
    const dictatorMail = db.insertMessage({
      from: 'term_dictator',
      to: `dispatch:${workerA.id}`,
      subject: 'Update',
      body: 'Status check',
      type: 'status',
      runId: run.id
    })
    const siblingMail = db.insertMessage({
      from: 'term_worker_b',
      to: `dispatch:${workerA.id}`,
      subject: 'Side note',
      body: 'Ping from sibling',
      type: 'status',
      runId: run.id
    })

    const access = replyAccess({
      params: { id: dictatorMail.id, body: 'On it', from: 'term_worker_a' },
      ctx: { runtime },
      caller: 'term_worker_a'
    })
    expect(access).toMatchObject({ kind: 'message', original: { id: dictatorMail.id } })

    expectOrchestrationErrorCode(
      () =>
        replyAccess({
          params: { id: siblingMail.id, body: 'Reply to sibling', from: 'term_worker_a' },
          ctx: { runtime },
          caller: 'term_worker_a'
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    // Post-worker_done settled worker is still blocked from replying to sibling mail.
    db.completeDispatch(workerA.id)
    expectOrchestrationErrorCode(
      () =>
        replyAccess({
          params: { id: siblingMail.id, body: 'Late reply', from: 'term_worker_a' },
          ctx: { runtime },
          caller: 'term_worker_a'
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    // Omitted --from with attested terminal evidence is still blocked.
    vi.spyOn(runtime, 'verifyOrchestrationCompatibilityCaller').mockReturnValue({
      hostScope: { kind: 'local', hostId: 'local' },
      terminalHandle: 'term_worker_a',
      paneKey: WORKER_A_PANE,
      processIncarnation: 'pty_a:inc_1',
      launchTokenHash: 'hash_a'
    })
    const evidence = {
      terminalHandle: 'term_worker_a',
      paneKey: WORKER_A_PANE,
      launchToken: 'secret'
    }
    expectOrchestrationErrorCode(
      () =>
        replyAccess({
          params: { id: siblingMail.id, body: 'No from flag' },
          ctx: { runtime, orchestrationCompatibilityEvidence: evidence },
          caller: undefined
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    // Spoofing --from term_dictator from an attested worker PTY is refused.
    expectOrchestrationErrorCode(
      () =>
        replyAccess({
          params: { id: siblingMail.id, body: 'Spoofed', from: 'term_dictator' },
          ctx: { runtime, orchestrationCompatibilityEvidence: evidence },
          caller: 'term_dictator'
        }),
      'consumer_fenced'
    )

    // Caller guard resolves the settled worker for non-orchestration methods and skips desktop callers.
    expect(
      resolveLayer2WorkerCallerDispatch({
        runtime,
        orchestrationCompatibilityEvidence: evidence
      })?.id
    ).toBe(workerA.id)
    expect(
      resolveLayer2WorkerCallerDispatch({
        runtime,
        caller: { kind: 'desktop' },
        orchestrationCompatibilityEvidence: evidence
      })
    ).toBeUndefined()
  })
})
