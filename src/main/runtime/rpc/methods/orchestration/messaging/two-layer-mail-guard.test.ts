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
import { AgentConversationRefusal } from '../../../../agent-conversations/agent-conversation-refusal'
import { sendToAgentConversation } from '../../../../agent-conversations/agent-conversation-send'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { RpcDispatcher } from '../../../dispatcher'
import { launchAgentOnHost } from '../../agent-launch/agent-launch'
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
import { prepareWorkerStart } from '../worker/worker-start-method'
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

async function expectAsyncOrchestrationErrorCode(
  fn: () => Promise<unknown>,
  code: string
): Promise<void> {
  let caught: unknown
  try {
    await fn()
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

  function mockAttestedCaller(terminalHandle: string, paneKey: string, processIncarnation: string) {
    vi.spyOn(runtime, 'verifyOrchestrationCompatibilityCaller').mockReturnValue({
      hostScope: { kind: 'local', hostId: 'local' },
      terminalHandle,
      paneKey,
      processIncarnation,
      launchTokenHash: `hash_${terminalHandle}`
    })
    vi.spyOn(runtime, 'getOrchestrationDispatchAuthority').mockReturnValue({
      hostScope: { kind: 'local', hostId: 'local' },
      runtimeId: 'rt_local',
      ptyId: `pty_${terminalHandle}`,
      worktreeId: 'repo::/tmp/repo',
      terminalHandle,
      paneKey,
      processIncarnation,
      launchTokenHash: `hash_${terminalHandle}`
    })
    return {
      terminalHandle,
      paneKey,
      launchToken: 'secret'
    }
  }

  function mockActiveRemoteAttachment(runId: string) {
    vi.spyOn(db, 'findActiveRemoteAttachmentForPane').mockReturnValue({
      home_run_id: runId,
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

  it('enforces two-layer send policy before remote attachment handling when a Layer 2 worker targets a sibling', async () => {
    const { run, workerB } = seedRunAndWorkers()
    const evidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    mockActiveRemoteAttachment(run.id)

    const response = await dispatcher.dispatch({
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
      resolveAndEnforceTwoLayerSendPolicy(db, {
        senderAddress: 'term_worker_a',
        senderPaneKey: WORKER_A_PANE,
        senderProcessIncarnation: 'pty_a:inc_2_recycled_while_active',
        to: `dispatch:${workerB.id}`
      })
    ).toBeUndefined()
  })

  it('still blocks settled Layer 2 worker after worker_done unless processIncarnation changed', () => {
    const { workerA, workerB } = seedRunAndWorkers()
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

  it('blocks retired coordinator gate handlers directly for Layer 2 workers', () => {
    seedRunAndWorkers()
    const evidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    const gateCtx = {
      runtime,
      orchestrationCompatibilityEvidence: evidence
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
  })

  it('blocks Layer 2 bypass surfaces across automations, terminals, worktrees, structured sessions, and bots', async () => {
    seedRunAndWorkers()
    const evidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    const workerEnvelope = {
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationCompatibilityEvidence: evidence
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
  })

  it('strips remote ask attachment delivery in Phase 1', async () => {
    const { run } = seedRunAndWorkers()
    const evidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    mockActiveRemoteAttachment(run.id)

    const res = await dispatcher.dispatch({
      id: 'req_orchestration.ask',
      authToken: 'local',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'req_orchestration.ask',
      orchestrationCompatibilityEvidence: evidence,
      method: 'orchestration.ask',
      params: { from: 'term_worker_a', question: 'Need remote guidance?' }
    })
    expect(res).toMatchObject({ ok: false, error: { code: PHASE1_STRIPPED_SURFACE_CODE } })
  })

  it('refuses sendToAgentConversation for active and settled Layer 2 workers while allowing Layer 1 Dictator and recycled panes', async () => {
    const { workerA } = seedRunAndWorkers()
    const buildAgentSendCtx = (
      evidence: ReturnType<typeof mockAttestedCaller>,
      requestId: string
    ) => ({
      runtime,
      orchestrationCompatibilityEvidence: evidence,
      orchestrationMutation: {
        requestId,
        method: 'agent.send',
        callerFingerprint: `fp_${requestId}`,
        payloadHash: `payload_${requestId}`
      },
      checkpointMutationReceipt: vi.fn(),
      recordMutationReceipt: vi.fn()
    })

    const activeWorkerEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    await expectAsyncOrchestrationErrorCode(
      () =>
        sendToAgentConversation(buildAgentSendCtx(activeWorkerEvidence, 'req_send_active'), {
          id: 'term_worker_b',
          text: 'ping sibling'
        }),
      PHASE1_STRIPPED_SURFACE_CODE
    )

    db.completeDispatch(workerA.id)
    await expectAsyncOrchestrationErrorCode(
      () =>
        sendToAgentConversation(buildAgentSendCtx(activeWorkerEvidence, 'req_send_settled'), {
          id: 'term_worker_b',
          text: 'ping sibling after worker_done'
        }),
      PHASE1_STRIPPED_SURFACE_CODE
    )

    const dictatorEvidence = mockAttestedCaller('term_dictator', DICTATOR_PANE, 'pty_dict:inc_1')
    await expect(
      sendToAgentConversation(buildAgentSendCtx(dictatorEvidence, 'req_send_dictator'), {
        id: 'term_worker_b',
        text: 'dictator check-in'
      })
    ).rejects.toBeInstanceOf(AgentConversationRefusal)

    const recycledEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_2')
    await expect(
      sendToAgentConversation(buildAgentSendCtx(recycledEvidence, 'req_send_recycled'), {
        id: 'term_worker_b',
        text: 'recycled pane check-in'
      })
    ).rejects.toBeInstanceOf(AgentConversationRefusal)
  })

  it('refuses agent.launch for active and settled Layer 2 workers while allowing Layer 1 Dictator and recycled panes', async () => {
    const { workerA } = seedRunAndWorkers()
    const launchParams = {
      agent: 'claude' as const,
      target: { kind: 'existing' as const, worktree: 'id:wt_1' }
    }

    const activeWorkerEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    await expectAsyncOrchestrationErrorCode(
      () =>
        launchAgentOnHost(launchParams, {
          runtime,
          orchestrationCompatibilityEvidence: activeWorkerEvidence
        }),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    db.completeDispatch(workerA.id)
    await expectAsyncOrchestrationErrorCode(
      () =>
        launchAgentOnHost(launchParams, {
          runtime,
          orchestrationCompatibilityEvidence: activeWorkerEvidence
        }),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    const dictatorEvidence = mockAttestedCaller('term_dictator', DICTATOR_PANE, 'pty_dict:inc_1')
    let dictatorError: unknown
    try {
      await launchAgentOnHost(launchParams, {
        runtime,
        orchestrationCompatibilityEvidence: dictatorEvidence
      })
    } catch (error) {
      dictatorError = error
    }
    expect(dictatorError).not.toBeInstanceOf(OrchestrationError)

    const recycledEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_2')
    let recycledError: unknown
    try {
      await launchAgentOnHost(launchParams, {
        runtime,
        orchestrationCompatibilityEvidence: recycledEvidence
      })
    } catch (error) {
      recycledError = error
    }
    expect(recycledError).not.toBeInstanceOf(OrchestrationError)
  })

  it('refuses runCreate, runUse, and workerStart for active and settled Layer 2 workers while allowing Layer 1 Dictator and recycled panes', async () => {
    const { run, workerA } = seedRunAndWorkers()

    const dispatchRunCreate = (
      from: string,
      evidence: ReturnType<typeof mockAttestedCaller>,
      id: string
    ) =>
      dispatcher.dispatch({
        id,
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: id,
        orchestrationCompatibilityEvidence: evidence,
        method: 'orchestration.runCreate',
        params: { from, objective: `Run from ${id}` }
      })

    const dispatchRunUse = (
      from: string,
      evidence: ReturnType<typeof mockAttestedCaller>,
      id: string
    ) =>
      dispatcher.dispatch({
        id,
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: id,
        orchestrationCompatibilityEvidence: evidence,
        method: 'orchestration.runUse',
        params: { from, id: run.id }
      })

    const activeWorkerEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    expect(
      await dispatchRunCreate('term_worker_a', activeWorkerEvidence, 'run_create_active')
    ).toMatchObject({ ok: false, error: { code: NESTED_WORKER_DEPTH_EXCEEDED_CODE } })
    expect(
      await dispatchRunUse('term_worker_a', activeWorkerEvidence, 'run_use_active')
    ).toMatchObject({ ok: false, error: { code: NESTED_WORKER_DEPTH_EXCEEDED_CODE } })
    await expectAsyncOrchestrationErrorCode(
      () =>
        prepareWorkerStart(
          { from: 'term_worker_a', agent: 'claude', spec: 'Nested worker' },
          { runtime, orchestrationCompatibilityEvidence: activeWorkerEvidence }
        ),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    db.completeDispatch(workerA.id)
    expect(
      await dispatchRunCreate('term_worker_a', activeWorkerEvidence, 'run_create_settled')
    ).toMatchObject({ ok: false, error: { code: NESTED_WORKER_DEPTH_EXCEEDED_CODE } })
    expect(
      await dispatchRunUse('term_worker_a', activeWorkerEvidence, 'run_use_settled')
    ).toMatchObject({ ok: false, error: { code: NESTED_WORKER_DEPTH_EXCEEDED_CODE } })
    await expectAsyncOrchestrationErrorCode(
      () =>
        prepareWorkerStart(
          { from: 'term_worker_a', agent: 'claude', spec: 'Nested worker after worker_done' },
          { runtime, orchestrationCompatibilityEvidence: activeWorkerEvidence }
        ),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    const dictatorEvidence = mockAttestedCaller('term_dictator', DICTATOR_PANE, 'pty_dict:inc_1')
    expect(
      await dispatchRunCreate('term_dictator', dictatorEvidence, 'run_create_dictator')
    ).toMatchObject({ ok: true })
    expect(
      await dispatchRunUse('term_dictator', dictatorEvidence, 'run_use_dictator')
    ).toMatchObject({ ok: true, result: { run: { id: run.id } } })
    const dictatorPrepared = await prepareWorkerStart(
      { from: 'term_dictator', agent: 'claude', spec: 'Dictator worker' },
      { runtime, orchestrationCompatibilityEvidence: dictatorEvidence }
    )
    expect(dictatorPrepared.bindRun().run.id).toBe(run.id)

    const recycledEvidence = mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_2')
    expect(
      await dispatchRunCreate('term_worker_a', recycledEvidence, 'run_create_recycled')
    ).toMatchObject({ ok: true })
    expect(
      await dispatchRunUse('term_worker_a', recycledEvidence, 'run_use_recycled')
    ).toMatchObject({ ok: true, result: { run: { id: run.id } } })
    const recycledPrepared = await prepareWorkerStart(
      { from: 'term_worker_a', agent: 'claude', spec: 'Recycled pane worker' },
      { runtime, orchestrationCompatibilityEvidence: recycledEvidence }
    )
    expect(recycledPrepared.bindRun().run.id).toBe(run.id)
  })
})
