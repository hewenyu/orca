import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../../../shared/orchestration/orchestration-runtime-capabilities'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId,
  type OrcaSessionId
} from '../../../../../../shared/agent-session/identity/orca-session-address'
import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../../shared/orchestration/topology/two-layer-topology-policy'
import { NESTED_WORKER_DEPTH_EXCEEDED_CODE } from '../../../../../../shared/orchestration/workers/nested-worker-depth'
import { PHASE1_STRIPPED_SURFACE_CODE } from '../../../../../../shared/personal/phase1-surface-policy'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { RpcDispatcher } from '../../../dispatcher'
import { AUTOMATION_METHODS } from '../../automations/automations'
import { BOT_KICKOFF_METHODS } from '../../bots-kickoff'
import { STRUCTURED_AGENT_SESSION_METHODS } from '../../structured-sessions/structured-agent-session'
import { AGENT_SESSION_METHODS } from '../../terminal/agent-session'
import { TERMINAL_LIFECYCLE_METHODS } from '../../terminal/terminal-lifecycle-methods'
import { TERMINAL_SEND_METHODS } from '../../terminal/terminal-send-method'
import { WORKTREE_METHODS } from '../../workspaces/worktree'
import { ORCHESTRATION_GATE_METHODS } from '../gates/gates'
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
    dispatcher = new RpcDispatcher({
      runtime,
      methods: [
        ...ORCHESTRATION_METHODS,
        ...AUTOMATION_METHODS,
        ...TERMINAL_LIFECYCLE_METHODS,
        ...TERMINAL_SEND_METHODS,
        ...WORKTREE_METHODS,
        ...AGENT_SESSION_METHODS,
        ...STRUCTURED_AGENT_SESSION_METHODS,
        ...BOT_KICKOFF_METHODS
      ]
    })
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

  it('blocks remaining Layer 2 bypass surfaces across orchestration, automations, terminals, worktrees, structured sessions, bots, and remote ask', async () => {
    const { run } = seedRunAndWorkers()
    vi.spyOn(runtime, 'verifyOrchestrationCompatibilityCaller').mockReturnValue({
      hostScope: { kind: 'local', hostId: 'local' },
      terminalHandle: 'term_worker_a',
      paneKey: WORKER_A_PANE,
      processIncarnation: 'pty_a:inc_1',
      launchTokenHash: 'hash_a'
    })
    const workerEnvelope = {
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationCompatibilityEvidence: {
        terminalHandle: 'term_worker_a',
        paneKey: WORKER_A_PANE,
        launchToken: 'secret'
      }
    }

    const expectBlocked = async (
      method: string,
      params: Record<string, unknown>,
      expectedCode: string
    ) => {
      const res = await dispatcher.dispatch({
        id: `req_${method}`,
        orchestrationRequestId: `req_${method}`,
        ...workerEnvelope,
        method,
        params
      })
      expect(res).toMatchObject({ ok: false, error: { code: expectedCode } })
    }

    // Retired coordinator gate handlers enforce the Layer 2 guard directly in addition to the contract fence.
    const gateCtx = {
      runtime,
      orchestrationCompatibilityEvidence: workerEnvelope.orchestrationCompatibilityEvidence
    }
    const runMethod = ORCHESTRATION_GATE_METHODS.find((m) => m.name === 'orchestration.run')!
    const runStopMethod = ORCHESTRATION_GATE_METHODS.find(
      (m) => m.name === 'orchestration.runStop'
    )!
    expectOrchestrationErrorCode(
      () => runMethod.handler({ spec: 'nested coordinator run' } as never, gateCtx as never),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    expectOrchestrationErrorCode(
      () => runStopMethod.handler({} as never, gateCtx as never),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    await expectBlocked(
      'automation.create',
      {
        name: 'nested',
        prompt: 'do work',
        agentId: 'claude',
        rrule: 'FREQ=DAILY;INTERVAL=1',
        dtstart: Date.now()
      },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'automation.update',
      { id: 'auto_1', updates: { name: 'changed' } },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked('automation.runNow', { id: 'auto_1' }, NESTED_WORKER_DEPTH_EXCEEDED_CODE)
    await expectBlocked(
      'terminal.create',
      { worktree: 'id:wt_1', launchAgent: 'claude' },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'terminal.create',
      { worktree: 'id:wt_1', command: 'claude -p hi' },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'terminal.split',
      { terminal: 'term_worker_a', command: 'codex' },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'terminal.send',
      { terminal: 'term_worker_b', text: 'inject sibling prompt', enter: true },
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )
    await expectBlocked(
      'worktree.create',
      { repo: 'repo_1', startupAgent: 'claude' },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    const mutationEnvelope = (op: string) => ({
      sessionId: DICTATOR_SESSION,
      clientOperationId: op,
      expectedRuntimeFence: null,
      payloadFingerprint: '0'.repeat(64)
    })
    await expectBlocked(
      'terminal.ensureAgentSession',
      {
        kind: 'automatic',
        sleepingCheckpointId: 'a'.repeat(32)
      },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'terminal.createAgentSession',
      {
        clientOperationId: `${Date.now()}-${'a'.repeat(32)}`,
        worktree: 'id:wt_1',
        agent: 'claude'
      },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'agentSession.create',
      {
        envelope: mutationEnvelope('op_create_1'),
        worktree: 'id:wt_1',
        agent: 'claude'
      },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'agentSession.ensure',
      {
        envelope: mutationEnvelope('op_ensure_1'),
        location: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: 'wt_1',
          workspaceKind: 'git-worktree'
        },
        provider: 'claude',
        agent: 'claude',
        accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/tmp/claude' },
        runtimeKind: 'native',
        providerHandle: { kind: 'claude', sessionId: 'prov_1', leafUuid: null }
      },
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )
    await expectBlocked(
      'agentSession.send',
      {
        envelope: mutationEnvelope('op_send_1'),
        body: {
          kind: 'message',
          role: 'user',
          blocks: [{ type: 'text', text: 'cross-session injection' }]
        }
      },
      TWO_LAYER_TOPOLOGY_VIOLATION_CODE
    )
    await expectBlocked('bots.kickoff.retry', { botId: 'bot_1' }, NESTED_WORKER_DEPTH_EXCEEDED_CODE)
    await expectBlocked('bots.chat.open', { botId: 'bot_1' }, NESTED_WORKER_DEPTH_EXCEEDED_CODE)

    // Remote ask attachment path is stripped in Phase 1.
    vi.spyOn(db, 'findActiveRemoteAttachmentForPane').mockReturnValue({
      home_run_id: run.id,
      dispatch_id: 'ctx_remote_1',
      task_id: 'task_remote_1',
      home_peer_fingerprint: 'peer_fp',
      protocol_version: 1,
      runtime_epoch: 'epoch_1',
      capability_hash: null,
      pane_key: WORKER_A_PANE,
      process_incarnation: 'pty_a:inc_1',
      state: 'ready',
      stage: 'ready',
      worktree_id: 'wt_1',
      terminal_handle: 'term_worker_a',
      setup_state: 'none',
      effects: '{}',
      residual_resources: '{}',
      to_worker_imported_sequence: 0,
      depth: 1,
      consumer_generation: 1,
      last_error: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    await expectBlocked(
      'orchestration.ask',
      { from: 'term_worker_a', question: 'Need remote guidance?' },
      PHASE1_STRIPPED_SURFACE_CODE
    )
  })
})
