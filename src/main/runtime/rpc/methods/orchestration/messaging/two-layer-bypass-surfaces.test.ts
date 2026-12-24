import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { TWO_LAYER_TOPOLOGY_VIOLATION_CODE } from '../../../../../../shared/orchestration/topology/two-layer-topology-policy'
import { NESTED_WORKER_DEPTH_EXCEEDED_CODE } from '../../../../../../shared/orchestration/workers/nested-worker-depth'
import { PHASE1_STRIPPED_SURFACE_CODE } from '../../../../../../shared/personal/phase1-surface-policy'
import { AgentConversationRefusal } from '../../../../agent-conversations/agent-conversation-refusal'
import { sendToAgentConversation } from '../../../../agent-conversations/agent-conversation-send'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { launchAgentOnHost } from '../../agent-launch/agent-launch'
import { ORCHESTRATION_GATE_METHODS } from '../gates/gates'
import { prepareWorkerStart } from '../worker/worker-start-method'
import {
  DICTATOR_PANE,
  DICTATOR_SESSION,
  WORKER_A_PANE,
  createTwoLayerTestHarness,
  expectAsyncOrchestrationErrorCode,
  expectOrchestrationErrorCode
} from './two-layer-test-fixture'

describe('two-layer bypass surfaces and orchestration controls', () => {
  let harness: ReturnType<typeof createTwoLayerTestHarness>

  beforeEach(() => {
    harness = createTwoLayerTestHarness()
  })

  afterEach(() => {
    harness.db.close()
  })

  it('blocks retired coordinator gate handlers directly for Layer 2 workers', () => {
    harness.seedRunAndWorkers()
    const evidence = harness.mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    const gateCtx = {
      runtime: harness.runtime,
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
    harness.seedRunAndWorkers()
    const evidence = harness.mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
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
      const res = await harness.dispatcher.dispatch({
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
      PHASE1_STRIPPED_SURFACE_CODE
    )
    await expectBlocked(
      'automation.update',
      { id: 'auto_1', updates: { name: 'changed' } },
      PHASE1_STRIPPED_SURFACE_CODE
    )
    await expectBlocked('automation.runNow', { id: 'auto_1' }, PHASE1_STRIPPED_SURFACE_CODE)
    await expectBlocked(
      'agentTeams.prepareLaunch',
      { paneKey: WORKER_A_PANE, env: {} },
      PHASE1_STRIPPED_SURFACE_CODE
    )
    await expectBlocked(
      'agentTeams.tmuxCompat',
      { teamId: 'team_1', token: 'tok_1', envPane: '%1', cwd: '/tmp', argv: ['split-window'] },
      PHASE1_STRIPPED_SURFACE_CODE
    )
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
    await expectBlocked('bots.kickoff.retry', { botId: 'bot_1' }, PHASE1_STRIPPED_SURFACE_CODE)
    await expectBlocked('bots.chat.open', { botId: 'bot_1' }, PHASE1_STRIPPED_SURFACE_CODE)
  })

  it('strips remote ask attachment delivery in Phase 1', async () => {
    const { run } = harness.seedRunAndWorkers()
    const evidence = harness.mockAttestedCaller('term_worker_a', WORKER_A_PANE, 'pty_a:inc_1')
    harness.mockActiveRemoteAttachment(run.id)

    const res = await harness.dispatcher.dispatch({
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
    const { workerA } = harness.seedRunAndWorkers()
    const buildAgentSendCtx = (
      evidence: ReturnType<typeof harness.mockAttestedCaller>,
      requestId: string
    ) => ({
      runtime: harness.runtime,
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

    const activeWorkerEvidence = harness.mockAttestedCaller(
      'term_worker_a',
      WORKER_A_PANE,
      'pty_a:inc_1'
    )
    await expectAsyncOrchestrationErrorCode(
      () =>
        sendToAgentConversation(buildAgentSendCtx(activeWorkerEvidence, 'req_send_active'), {
          id: 'term_worker_b',
          text: 'ping sibling'
        }),
      PHASE1_STRIPPED_SURFACE_CODE
    )

    harness.db.completeDispatch(workerA.id)
    await expectAsyncOrchestrationErrorCode(
      () =>
        sendToAgentConversation(buildAgentSendCtx(activeWorkerEvidence, 'req_send_settled'), {
          id: 'term_worker_b',
          text: 'ping sibling after worker_done'
        }),
      PHASE1_STRIPPED_SURFACE_CODE
    )

    const dictatorEvidence = harness.mockAttestedCaller(
      'term_dictator',
      DICTATOR_PANE,
      'pty_dict:inc_1'
    )
    await expect(
      sendToAgentConversation(buildAgentSendCtx(dictatorEvidence, 'req_send_dictator'), {
        id: 'term_worker_b',
        text: 'dictator check-in'
      })
    ).rejects.toBeInstanceOf(AgentConversationRefusal)

    const recycledEvidence = harness.mockAttestedCaller(
      'term_worker_a',
      WORKER_A_PANE,
      'pty_a:inc_2'
    )
    await expect(
      sendToAgentConversation(buildAgentSendCtx(recycledEvidence, 'req_send_recycled'), {
        id: 'term_worker_b',
        text: 'recycled pane check-in'
      })
    ).rejects.toBeInstanceOf(AgentConversationRefusal)
  })

  it('refuses agent.launch for active and settled Layer 2 workers while allowing Layer 1 Dictator and recycled panes', async () => {
    const { workerA } = harness.seedRunAndWorkers()
    const launchParams = {
      agent: 'claude' as const,
      target: { kind: 'existing' as const, worktree: 'id:wt_1' }
    }

    const activeWorkerEvidence = harness.mockAttestedCaller(
      'term_worker_a',
      WORKER_A_PANE,
      'pty_a:inc_1'
    )
    await expectAsyncOrchestrationErrorCode(
      () =>
        launchAgentOnHost(launchParams, {
          runtime: harness.runtime,
          orchestrationCompatibilityEvidence: activeWorkerEvidence
        }),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    harness.db.completeDispatch(workerA.id)
    await expectAsyncOrchestrationErrorCode(
      () =>
        launchAgentOnHost(launchParams, {
          runtime: harness.runtime,
          orchestrationCompatibilityEvidence: activeWorkerEvidence
        }),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    const dictatorEvidence = harness.mockAttestedCaller(
      'term_dictator',
      DICTATOR_PANE,
      'pty_dict:inc_1'
    )
    let dictatorError: unknown
    try {
      await launchAgentOnHost(launchParams, {
        runtime: harness.runtime,
        orchestrationCompatibilityEvidence: dictatorEvidence
      })
    } catch (error) {
      dictatorError = error
    }
    expect(dictatorError).not.toBeInstanceOf(OrchestrationError)

    const recycledEvidence = harness.mockAttestedCaller(
      'term_worker_a',
      WORKER_A_PANE,
      'pty_a:inc_2'
    )
    let recycledError: unknown
    try {
      await launchAgentOnHost(launchParams, {
        runtime: harness.runtime,
        orchestrationCompatibilityEvidence: recycledEvidence
      })
    } catch (error) {
      recycledError = error
    }
    expect(recycledError).not.toBeInstanceOf(OrchestrationError)
  })

  it('refuses runCreate, runUse, and workerStart for active and settled Layer 2 workers while allowing Layer 1 Dictator and recycled panes', async () => {
    const { run, workerA } = harness.seedRunAndWorkers()

    const dispatchRunCreate = (
      from: string,
      evidence: ReturnType<typeof harness.mockAttestedCaller>,
      id: string
    ) =>
      harness.dispatcher.dispatch({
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
      evidence: ReturnType<typeof harness.mockAttestedCaller>,
      id: string
    ) =>
      harness.dispatcher.dispatch({
        id,
        authToken: 'local',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: id,
        orchestrationCompatibilityEvidence: evidence,
        method: 'orchestration.runUse',
        params: { from, id: run.id }
      })

    const activeWorkerEvidence = harness.mockAttestedCaller(
      'term_worker_a',
      WORKER_A_PANE,
      'pty_a:inc_1'
    )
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
          { runtime: harness.runtime, orchestrationCompatibilityEvidence: activeWorkerEvidence }
        ),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    harness.db.completeDispatch(workerA.id)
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
          { runtime: harness.runtime, orchestrationCompatibilityEvidence: activeWorkerEvidence }
        ),
      NESTED_WORKER_DEPTH_EXCEEDED_CODE
    )

    const dictatorEvidence = harness.mockAttestedCaller(
      'term_dictator',
      DICTATOR_PANE,
      'pty_dict:inc_1'
    )
    expect(
      await dispatchRunCreate('term_dictator', dictatorEvidence, 'run_create_dictator')
    ).toMatchObject({ ok: true })
    expect(
      await dispatchRunUse('term_dictator', dictatorEvidence, 'run_use_dictator')
    ).toMatchObject({ ok: true, result: { run: { id: run.id } } })
    const dictatorPrepared = await prepareWorkerStart(
      { from: 'term_dictator', agent: 'claude', spec: 'Dictator worker' },
      { runtime: harness.runtime, orchestrationCompatibilityEvidence: dictatorEvidence }
    )
    expect(dictatorPrepared.bindRun().run.id).toBe(run.id)

    const recycledEvidence = harness.mockAttestedCaller(
      'term_worker_a',
      WORKER_A_PANE,
      'pty_a:inc_2'
    )
    expect(
      await dispatchRunCreate('term_worker_a', recycledEvidence, 'run_create_recycled')
    ).toMatchObject({ ok: true })
    expect(
      await dispatchRunUse('term_worker_a', recycledEvidence, 'run_use_recycled')
    ).toMatchObject({ ok: true, result: { run: { id: run.id } } })
    const recycledPrepared = await prepareWorkerStart(
      { from: 'term_worker_a', agent: 'claude', spec: 'Recycled pane worker' },
      { runtime: harness.runtime, orchestrationCompatibilityEvidence: recycledEvidence }
    )
    expect(recycledPrepared.bindRun().run.id).toBe(run.id)
  })
})
