import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SLOTS } from '../../../../../../shared/personal/agent-slots'
import { personalOrchestrationService } from '../../../../../personal/personal-orchestration-service'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { formatOrcaSessionAddress } from '../../../../../../shared/agent-session/identity/orca-session-address'
import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../../shared/orchestration/topology/two-layer-topology-policy'
import { resolveLayer2WorkerCallerDispatch } from '../two-layer-caller-guard'
import { replyAccess } from './reply-access'
import { resolveAndEnforceTwoLayerSendPolicy } from './two-layer-mail-guard'
import {
  DICTATOR_PANE,
  DICTATOR_SESSION,
  WORKER_A_PANE,
  WORKER_SESSION,
  createTwoLayerTestHarness,
  expectOrchestrationErrorCode
} from './two-layer-test-fixture'

describe('two-layer mail guard and topology wiring', () => {
  let harness: ReturnType<typeof createTwoLayerTestHarness>

  beforeEach(() => {
    harness = createTwoLayerTestHarness()
  })

  afterEach(() => {
    harness.db.close()
  })

  const getDb = () => harness.db
  const getRuntime = () => harness.runtime
  const getDispatcher = () => harness.dispatcher
  const seedRunAndWorkers = () => harness.seedRunAndWorkers()
  const mockAttestedCaller = (handle: string, paneKey: string, incarnation: string) =>
    harness.mockAttestedCaller(handle, paneKey, incarnation)
  const mockActiveRemoteAttachment = (runId: string) => harness.mockActiveRemoteAttachment(runId)

  it('allows Layer 1 Dictator to send --to dispatch:<worker> (regression for target dispatchId bug)', async () => {
    const { workerA } = seedRunAndWorkers()

    expect(
      resolveAndEnforceTwoLayerSendPolicy(getDb(), {
        senderAddress: 'term_dictator',
        senderPaneKey: DICTATOR_PANE,
        senderOrcaSessionId: DICTATOR_SESSION,
        to: `dispatch:${workerA.id}`
      })
    ).toBeUndefined()

    const response = await getDispatcher().dispatch({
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

  it('enforces two-layer send policy before remote attachment handling when a Layer 2 worker targets a sibling', async () => {
    const { run, workerB } = seedRunAndWorkers()
    const evidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    mockActiveRemoteAttachment(run.id)

    const response = await getDispatcher().dispatch({
      id: 'send_worker_to_sibling_with_remote_attachment',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_worker_sibling_remote',
      orchestrationCompatibilityEvidence: evidence,
      method: 'orchestration.send',
      params: {
        from: 'term_worker_a',
        to: `dispatch:${workerB.id}`,
        subject: 'Side channel',
        body: 'Should be blocked by topology policy first'
      }
    })
    expect(response).toMatchObject({
      ok: false,
      error: { code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE }
    })
  })

  it('blocks active terminal Layer 2 worker from messaging sibling or @all, while allowing owning Dictator targets', () => {
    const { run, workerA, workerB } = seedRunAndWorkers()
    const db = getDb()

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
  })

  it('enforces two-layer send policy for structured-session Layer 2 workers via assignee_orca_session_id', () => {
    const { run, workerB } = seedRunAndWorkers()
    const db = getDb()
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

  it('exempts Dictator self-created bookkeeping dispatches from Layer 2 send restrictions', () => {
    const { run, workerB } = seedRunAndWorkers()
    const db = getDb()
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
  })

  it('prevents a settled Layer 2 worker from masking itself with a newer self-created bookkeeping dispatch', () => {
    const { run, workerA, workerB } = seedRunAndWorkers()
    const db = getDb()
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

  it('treats a recycled pane with a different processIncarnation as non-worker even while an older dispatch is active', () => {
    const { workerB } = seedRunAndWorkers()

    expect(
      resolveAndEnforceTwoLayerSendPolicy(getDb(), {
        senderAddress: 'term_worker_a',
        senderPaneKey: WORKER_A_PANE,
        senderProcessIncarnation: 'pty_a:inc_2_recycled_while_active',
        to: `dispatch:${workerB.id}`
      })
    ).toBeUndefined()
  })

  it('still blocks settled Layer 2 worker after worker_done unless processIncarnation changed', () => {
    const { workerA, workerB } = seedRunAndWorkers()
    const db = getDb()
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

  it('allows active Layer 2 worker replies to owning Dictator mail and blocks sibling mail replies', () => {
    const { run, workerA } = seedRunAndWorkers()
    const db = getDb()
    const runtime = getRuntime()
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
  })

  it('blocks settled, omitted-from, and spoofed-from Layer 2 worker replies and skips desktop callers in caller guard', () => {
    const { run, workerA } = seedRunAndWorkers()
    const db = getDb()
    const runtime = getRuntime()
    const siblingMail = db.insertMessage({
      from: 'term_worker_b',
      to: `dispatch:${workerA.id}`,
      subject: 'Side note',
      body: 'Ping from sibling',
      type: 'status',
      runId: run.id
    })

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

    const evidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    expectOrchestrationErrorCode(
      () =>
        replyAccess({
          params: { id: siblingMail.id, body: 'No from flag' },
          ctx: { runtime, orchestrationCompatibilityEvidence: evidence },
          caller: undefined
        }),
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )

    expectOrchestrationErrorCode(
      () =>
        replyAccess({
          params: { id: siblingMail.id, body: 'Spoofed', from: 'term_dictator' },
          ctx: { runtime, orchestrationCompatibilityEvidence: evidence },
          caller: 'term_dictator'
        }),
      'consumer_fenced'
    )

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

  it('does not drain in-flight wave or trigger hot-reload when worker_done is rejected', async () => {
    const { workerA, workerB } = seedRunAndWorkers()
    const repo = mkdtempSync(join(tmpdir(), 'orca-personal-wave-reject-'))
    try {
      const initial = personalOrchestrationService.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
      personalOrchestrationService.startDevRun(repo, 'run_reject_test', DEFAULT_AGENT_SLOTS)
      expect(personalOrchestrationService.recordBatonDispatchedIfActive(repo, workerA.id)).toBe(
        true
      )
      personalOrchestrationService.saveRepoConfig(
        repo,
        {
          dictatorSlotId: initial.config!.dictatorSlotId,
          workerBindings: initial.config!.workerBindings,
          workflow: initial.config!.workflow
        },
        DEFAULT_AGENT_SLOTS
      )

      const workerEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
      const rejected = await getDispatcher().dispatch({
        id: 'send_rejected_worker_done',
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'req_rejected_worker_done',
        orchestrationCompatibilityEvidence: workerEvidence,
        method: 'orchestration.send',
        params: {
          from: 'term_worker_a',
          subject: 'Mismatched task completion',
          type: 'worker_done',
          payload: JSON.stringify({
            taskId: workerB.task_id,
            dispatchId: workerA.id,
            outcome: 'succeeded'
          })
        }
      })
      expect(rejected).toMatchObject({
        ok: true,
        result: { lifecycle: { action: 'rejected', code: 'task_dispatch_mismatch' } }
      })

      const stillInFlight = personalOrchestrationService.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
      expect(stillInFlight.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([workerA.id])
      expect(stillInFlight.state.activeDevRun?.appliedRevision).toBe(1)
      expect(stillInFlight.state.pendingHotReload).toBe(true)

      const accepted = await getDispatcher().dispatch({
        id: 'send_accepted_worker_done',
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'req_accepted_worker_done',
        orchestrationCompatibilityEvidence: workerEvidence,
        method: 'orchestration.send',
        params: {
          from: 'term_worker_a',
          subject: 'Valid completion',
          type: 'worker_done',
          payload: JSON.stringify({
            taskId: workerA.task_id,
            dispatchId: workerA.id,
            outcome: 'succeeded'
          })
        }
      })
      expect(accepted).toMatchObject({
        ok: true,
        result: { lifecycle: { action: 'completed' } }
      })

      const drained = personalOrchestrationService.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
      expect(drained.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
      expect(drained.state.activeDevRun?.appliedRevision).toBe(2)
      expect(drained.state.pendingHotReload).toBe(false)
    } finally {
      personalOrchestrationService.finishDevRun(repo, DEFAULT_AGENT_SLOTS)
      rmSync(repo, { recursive: true, force: true })
    }
  })

  it('drains in-flight wave and activates pendingHotReload on workerStop and workerAbandon', async () => {
    const { workerA, workerB } = seedRunAndWorkers()
    const repo = mkdtempSync(join(tmpdir(), 'orca-personal-wave-stop-'))
    try {
      const initial = personalOrchestrationService.initRepoConfig(repo, DEFAULT_AGENT_SLOTS)
      personalOrchestrationService.startDevRun(repo, 'run_stop_abandon', DEFAULT_AGENT_SLOTS)
      expect(personalOrchestrationService.recordBatonDispatchedIfActive(repo, workerA.id)).toBe(
        true
      )
      expect(personalOrchestrationService.recordBatonDispatchedIfActive(repo, workerB.id)).toBe(
        true
      )
      personalOrchestrationService.saveRepoConfig(
        repo,
        {
          dictatorSlotId: initial.config!.dictatorSlotId,
          workerBindings: initial.config!.workerBindings,
          workflow: initial.config!.workflow
        },
        DEFAULT_AGENT_SLOTS
      )

      const dictatorEvidence = mockAttestedCaller('term_dictator', DICTATOR_PANE, 'pty_dict:inc_1')
      const stopped = await getDispatcher().dispatch({
        id: 'stop_worker_a',
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'req_stop_worker_a',
        orchestrationCompatibilityEvidence: dictatorEvidence,
        method: 'orchestration.workerStop',
        params: { dispatch: workerA.id }
      })
      expect(stopped).toMatchObject({ ok: true })
      const afterStop = personalOrchestrationService.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
      expect(afterStop.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([workerB.id])
      expect(afterStop.state.activeDevRun?.appliedRevision).toBe(1)
      expect(afterStop.state.pendingHotReload).toBe(true)

      const abandoned = await getDispatcher().dispatch({
        id: 'abandon_worker_b',
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'req_abandon_worker_b',
        orchestrationCompatibilityEvidence: dictatorEvidence,
        method: 'orchestration.workerAbandon',
        params: { dispatch: workerB.id }
      })
      expect(abandoned).toMatchObject({ ok: true })
      const afterAbandon = personalOrchestrationService.getRepoSnapshot(repo, DEFAULT_AGENT_SLOTS)
      expect(afterAbandon.state.activeDevRun?.inFlightWorkerDispatchIds).toEqual([])
      expect(afterAbandon.state.activeDevRun?.appliedRevision).toBe(2)
      expect(afterAbandon.state.pendingHotReload).toBe(false)
    } finally {
      personalOrchestrationService.finishDevRun(repo, DEFAULT_AGENT_SLOTS)
      rmSync(repo, { recursive: true, force: true })
    }
  })

  it('refuses workerStop, workerAbandon, workerRelease, and workerRetain for active and settled Layer 2 workers while allowing Dictator and desktop callers', async () => {
    const { workerA, workerB } = seedRunAndWorkers()
    const workerEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    const lifecycleMethods = [
      'orchestration.workerStop',
      'orchestration.workerAbandon',
      'orchestration.workerRelease',
      'orchestration.workerRetain'
    ] as const

    for (const method of lifecycleMethods) {
      const res = await getDispatcher().dispatch({
        id: `active_${method}`,
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: `req_active_${method}`,
        orchestrationCompatibilityEvidence: workerEvidence,
        method,
        params: { dispatch: workerB.id }
      })
      expect(res).toMatchObject({
        ok: false,
        error: { code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE }
      })
    }

    getDb().completeDispatch(workerA.id)
    for (const method of lifecycleMethods) {
      const res = await getDispatcher().dispatch({
        id: `settled_${method}`,
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: `req_settled_${method}`,
        orchestrationCompatibilityEvidence: workerEvidence,
        method,
        params: { dispatch: workerB.id }
      })
      expect(res).toMatchObject({
        ok: false,
        error: { code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE }
      })
    }

    const desktopStop = await getDispatcher().dispatch(
      {
        id: 'desktop_worker_stop',
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'req_desktop_worker_stop',
        orchestrationCompatibilityEvidence: workerEvidence,
        method: 'orchestration.workerStop',
        params: { dispatch: workerB.id }
      },
      { caller: { kind: 'desktop' } }
    )
    expect(desktopStop).toMatchObject({ ok: true })
  })

  it('allows honest active and settled Layer 2 worker sends targeting own dispatch:<own_id> while still blocking non-rewritten self sends and sibling dispatch:<other_id>', async () => {
    const { run, workerA, workerB } = seedRunAndWorkers()
    const workerEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')

    const nonRewrittenSelfStatus = await getDispatcher().dispatch({
      id: 'active_self_status',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_active_self_status',
      orchestrationCompatibilityEvidence: workerEvidence,
      method: 'orchestration.send',
      params: {
        from: 'term_worker_a',
        to: `dispatch:${workerA.id}`,
        subject: 'Self status without rewrite',
        type: 'status'
      }
    })
    expect(nonRewrittenSelfStatus).toMatchObject({
      ok: false,
      error: { code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE }
    })

    const activeDone = await getDispatcher().dispatch({
      id: 'active_own_dispatch_done',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_active_own_dispatch_done',
      orchestrationCompatibilityEvidence: workerEvidence,
      method: 'orchestration.send',
      params: {
        from: 'term_worker_a',
        to: `dispatch:${workerA.id}`,
        subject: 'Completed work',
        type: 'worker_done',
        payload: JSON.stringify({
          taskId: workerA.task_id,
          dispatchId: workerA.id,
          outcome: 'succeeded'
        })
      }
    })
    expect(activeDone).toMatchObject({
      ok: true,
      result: { lifecycle: { action: 'completed' } }
    })

    const settledFollowUp = await getDispatcher().dispatch({
      id: 'settled_own_dispatch_status',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_settled_own_dispatch_status',
      orchestrationCompatibilityEvidence: workerEvidence,
      method: 'orchestration.send',
      params: {
        from: 'term_worker_a',
        to: `dispatch:${workerA.id}`,
        subject: 'Late note for coordinator',
        type: 'status'
      }
    })
    expect(settledFollowUp).toMatchObject({ ok: true })

    mockActiveRemoteAttachment(run.id)
    const siblingBlocked = await getDispatcher().dispatch({
      id: 'settled_sibling_with_remote_attachment',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_settled_sibling_remote',
      orchestrationCompatibilityEvidence: workerEvidence,
      method: 'orchestration.send',
      params: {
        from: 'term_worker_a',
        to: `dispatch:${workerB.id}`,
        subject: 'Sibling ping',
        type: 'status'
      }
    })
    expect(siblingBlocked).toMatchObject({
      ok: false,
      error: { code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE }
    })
  })
})
