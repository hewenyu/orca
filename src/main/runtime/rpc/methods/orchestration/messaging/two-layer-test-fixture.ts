import { expect, vi } from 'vitest'
import {
  isOrcaSessionId,
  type OrcaSessionId
} from '../../../../../../shared/agent-session/identity/orca-session-address'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { RpcDispatcher } from '../../../dispatcher'
import { botsDisabledMessage } from '../../../../../../shared/personal/phase1-surface-policy'
import { AUTOMATION_METHODS } from '../../automations/automations'
import { createDisabledPhase1RpcMethods } from '../../phase1-disabled-rpc-methods'
import { STRUCTURED_AGENT_SESSION_METHODS } from '../../structured-sessions/structured-agent-session'
import { AGENT_SESSION_METHODS } from '../../terminal/agent-session'
import { TERMINAL_LIFECYCLE_METHODS } from '../../terminal/terminal-lifecycle-methods'
import { TERMINAL_SEND_METHODS } from '../../terminal/terminal-send-method'
import { WORKTREE_METHODS } from '../../workspaces/worktree'
import { ORCHESTRATION_METHODS } from '../orchestration'

export const DICTATOR_PANE = 'tab_dictator:11111111-1111-4111-8111-111111111111'
export const WORKER_A_PANE = 'tab_worker_a:22222222-2222-4222-8222-222222222222'
export const WORKER_B_PANE = 'tab_worker_b:33333333-3333-4333-8333-333333333333'
export const DICTATOR_SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as OrcaSessionId
export const WORKER_SESSION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' as OrcaSessionId

export function expectOrchestrationErrorCode(fn: () => unknown, code: string): void {
  let caught: unknown
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(OrchestrationError)
  expect((caught as OrchestrationError).code).toBe(code)
}

export async function expectAsyncOrchestrationErrorCode(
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

export function createTwoLayerTestHarness() {
  const panes: Record<string, string> = {
    term_dictator: DICTATOR_PANE,
    term_worker_a: WORKER_A_PANE,
    term_worker_b: WORKER_B_PANE
  }
  const db = new OrchestrationDb(':memory:')
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getTerminalHandleForPaneKey').mockReturnValue(null)
  vi.spyOn(runtime, 'getLiveTerminalPaneKey').mockImplementation((h) => panes[h] ?? null)
  vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((h) => panes[h] ?? null)
  runtime.setOrchestrationDb(db)
  const dispatcher = new RpcDispatcher({
    runtime,
    methods: [
      ...ORCHESTRATION_METHODS,
      ...AUTOMATION_METHODS,
      ...TERMINAL_LIFECYCLE_METHODS,
      ...TERMINAL_SEND_METHODS,
      ...WORKTREE_METHODS,
      ...AGENT_SESSION_METHODS,
      ...STRUCTURED_AGENT_SESSION_METHODS,
      ...createDisabledPhase1RpcMethods(
        ['bots.kickoff.retry', 'bots.chat.open'],
        botsDisabledMessage()
      )
    ]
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
    vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockImplementation((handle) =>
      handle === terminalHandle ? processIncarnation : null
    )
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

  return {
    db,
    runtime,
    dispatcher,
    seedRunAndWorkers,
    mockAttestedCaller,
    mockActiveRemoteAttachment
  }
}
