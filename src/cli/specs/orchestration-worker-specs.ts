import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import {
  PERSONAL_PHASE1_SURFACES,
  PERSONAL_SUPPORTED_TUI_AGENTS
} from '../../shared/personal/phase1-surface-policy'
import type { CommandSpec } from '../discovery/command-spec'

export const ORCHESTRATION_WORKER_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['orchestration', 'worker-start'],
    summary: 'Start one local supervised Layer 2 worker',
    usage: PERSONAL_PHASE1_SURFACES.bots
      ? 'orca orchestration worker-start (--task <task_id> | --spec <text> | --spec-file <path|->) [--keep-open] [--worktree <current|selector|new-child|new-top-level>] (--agent <agent> | --terminal <handle>) [--task-title <text>] [--deps <json_array>] [--parent <task_id>] [--model <id>] [--effort <level>] [--name <name>] [--repo <selector>] [--base-branch <ref>] [--display-name <text>] [--comment <text>] [--setup <run|skip|inherit>] [--retry-of <dispatch_id>] [--timeout-ms <n>] [--run <run_id>] [--from <handle>] [--retry-request <id>] [--item <n>] [--for <message_id>] [--json]'
      : 'orca orchestration worker-start (--task <task_id> | --spec <text> | --spec-file <path|->) [--keep-open] [--worktree <current|selector|new-child|new-top-level>] (--agent <agent> | --terminal <handle>) [--task-title <text>] [--deps <json_array>] [--parent <task_id>] [--model <id>] [--effort <level>] [--name <name>] [--repo <selector>] [--base-branch <ref>] [--display-name <text>] [--comment <text>] [--setup <run|skip|inherit>] [--retry-of <dispatch_id>] [--timeout-ms <n>] [--run <run_id>] [--from <handle>] [--retry-request <id>] [--for <message_id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'task',
      'spec',
      'spec-file',
      'keep-open',
      'task-title',
      'deps',
      'parent',
      'on',
      'worktree',
      'name',
      'repo',
      'base-branch',
      'display-name',
      'comment',
      'setup',
      'agent',
      'model',
      'effort',
      'terminal',
      'retry-of',
      'timeout-ms',
      'run',
      'from',
      'retry-request',
      'item',
      'for'
    ],
    identityFlagRoles: { from: 'caller', terminal: 'target' },
    notes: [
      'Strict two-layer orchestration: only the Layer 1 coordinator may start Layer 2 workers locally; workers cannot spawn nested Layer 3 workers.',
      ...(PERSONAL_PHASE1_SURFACES.bots
        ? [
            "--item <n> (from a bot's own chat) links the worker to that item and moves your own item to In progress, unless it still asks your owner a question (it stays Needs you); another bot's item keeps its status. Link every worker you start for an item, reviewers included."
          ]
        : []),
      '--for <message id> links the worker to a question you took and are starting it to answer. The start never fails on it: the receipt says when the question could not be linked, and why.',
      'With --spec and no bound Run, a coordinator gets a new Run bound to it, named after the Task title; the receipt names the Run it created or joined.',
      'Current and existing worktrees never rerun setup; a fresh agent terminal is created unless --terminal is explicit.',
      "When reusing --terminal, omit --worktree to start in that terminal's own workspace; current means the coordinator worktree.",
      "Reusing a settled worker's terminal with --terminal before its autoReleaseAt cancels that automatic release; after it, the start is refused while the release runs.",
      'A terminal the user kept open takes --terminal work and stays kept open.',
      `--agent takes a supported Sunshine agent id: ${PERSONAL_SUPPORTED_TUI_AGENTS.join(', ')}.`,
      '--model supports Claude, Codex, and Antigravity opaque provider model ids; --effort sets reasoning effort with or without --model on supported agents. Neither can combine with --terminal.',
      'Finished workers close on their own unless started with --keep-open; a worker started in a new worktree (new-child or new-top-level) is kept open when the receipt says keepOpenByDefault, so release it when no one will use its chat.',
      'New worktrees use agent-first creation; without --setup, setup runs only when the project runs it by default, and setup that includes shared orca.yaml commands is skipped until they are approved for the repository (approve them in Orca or pass --setup run). Repository start-immediately runs setup beside the agent; wait-for-setup gates agent readiness and task input.',
      'New worktrees without --name get the name Orca gives an unnamed workspace; the receipt names it.',
      'Creation flags (--name, --repo, --base-branch, --display-name, --comment, --setup) are rejected for current/existing worktrees. Use --repo on this local Orca runtime.',
      "How the worker runs follows the user's own setting for new agent tabs; there is no flag for it and no caller needs to ask. A dispatch the setting cannot apply to still starts, so the placement, agent, and launch options passed here are always the ones honoured.",
      'Drive every worker the same way whichever way it was started: the same orchestration verbs, the same handle. Mail, dispatch, worker-show, worker-read and the whole lifecycle behave identically. The start receipt records which one ran, for operators and telemetry.',
      'Not every worker has a terminal. Read output with worker-read --source auto or --source transcript, which always work; --source terminal is refused when there is none, and orca terminal verbs do not accept every worker handle. Nothing above needs you to know which kind you have — the orchestration verbs cover all of them.',
      "--retry-of needs --task naming the failed Task (--spec creates a new one). Without --worktree or --terminal, it reuses the retried Dispatch's workspace (failing if that workspace is gone or unrecorded); without --terminal, --agent defaults from the retried Dispatch, and --model/--effort carry over as a unit when neither is passed and supported on the retry target.",
      '--spec-file reads the spec from a file (relative to the current directory) or stdin (-) on this machine, so quotes and backticks need no shell escaping.',
      '--keep-open keeps the worker open after it finishes, as worker-keep-open does right after start.',
      'The call exits 0 for ready, and in the concise view for a start whose turn was not yet observed (--full exits 1 for anything but ready). Failed or outcome_unknown exits 1 and JSON includes stage/failedStage, setup, effects, residualResources, and recovery commands when needed.'
    ]
  },
  {
    path: ['orchestration', 'worker-show'],
    summary: 'Inspect one supervised worker Dispatch',
    usage: 'orca orchestration worker-show --dispatch <dispatch_id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch'],
    notes: [
      'A Dispatch created by orchestration dispatch is shown as unsupervised and reports the exact adopted terminal when its identity is still provable.',
      'observation.agentWait names a worker parked on a prompt only a human can answer, with the evidence that proved it (hook, prompt-text, or title). Null means Orca looked and found no wait. An absent field means it never looked — an older host, an unverifiable worker identity, an unreadable pane, or an agent probe that did not answer in time — and never means the worker is not waiting. A waiting worker is healthy, not failed.'
    ]
  },
  {
    path: ['orchestration', 'worker-read'],
    summary: 'Read bounded output from one supervised worker',
    usage:
      'orca orchestration worker-read --dispatch <dispatch_id> [--source <auto|transcript|terminal>] [--cursor <cursor>] [--limit <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'source', 'cursor', 'limit'],
    notes: [
      'The default auto source uses an exact hook-reported transcript when available and otherwise returns labeled terminal output.',
      'A Dispatch created by orchestration dispatch reads from its adopted terminal with worker status unsupervised.',
      'Output stays readable after the terminal is released, including an automatic release after worker_done.',
      'A returned cursor is pinned to the exact source; start a fresh read if Orca reports source_changed.'
    ]
  },
  {
    path: ['orchestration', 'worker-stop'],
    destructive: true,
    summary: 'Fence one Dispatch and stop its supervised agent terminal',
    usage:
      'orca orchestration worker-stop --dispatch <dispatch_id> [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'retry-request'],
    notes: [
      'A Dispatch created by orchestration dispatch is fenced without closing its unsupervised terminal process.',
      'A worker attached with worker-start --terminal to a terminal that start did not create is fenced and its terminal stays open; to stop it, run terminal close --terminal <handle> with the handle from worker-show.',
      'processAction closed_agent_terminal means Orca issued the close (do not also run terminal close); stop_unknown exits 1 and may still report it when the agent exit was not proven.',
      'Also closes the startup tabs its start opened, the setup terminal once setup has finished (a failed setup stays open), and terminals its agent created without --keep-open; a setup still running keeps running.',
      'Never deletes the worktree or touches unrelated processes.'
    ]
  },
  {
    // Gated by a user setting; the escalation names it only when on, so group help never does.
    path: ['orchestration', 'approve'],
    hidden: true,
    summary:
      "Allow a worker's permission prompt with a reason, when the user lets coordinators approve",
    usage:
      'orca orchestration approve --dispatch <dispatch_id> --prompt <approval_id> --reason <text> [--from <handle>] [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'prompt', 'reason', 'from', 'retry-request'],
    identityFlagRoles: { from: 'caller' },
    notes: [
      "Refused unless the user turned on Let coordinators approve worker permission prompts in Orca's settings on the machine running the worker; the escalation shows this command only then.",
      "The user still sees Allow and Deny; the first answer wins. A prompt the worker's agent lets only a person approve is refused and stays with the user.",
      "Orca picks the prompt's own allow-once option, never a standing rule."
    ]
  },
  {
    path: ['orchestration', 'deny'],
    summary: "Deny a worker's permission prompt with a reason; the worker carries on",
    usage:
      'orca orchestration deny --dispatch <dispatch_id> --prompt <approval_id> --reason <text> [--from <handle>] [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'prompt', 'reason', 'from', 'retry-request'],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'The approval id is in the escalation that reported the prompt. Agents can allow one only with orchestration approve, when the user allows it.',
      "Orca picks the prompt's own refuse-once option, never a standing rule or a stop, and refuses when there is none.",
      "When the agent's prompt takes no message, the reason reaches the worker as its next mail."
    ]
  },
  {
    path: ['orchestration', 'worker-abandon'],
    summary: 'Fence a worker without claiming its process stopped',
    usage:
      'orca orchestration worker-abandon --dispatch <dispatch_id> [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'retry-request'],
    notes: ['Retains all possibly-live resources and performs no process or filesystem action.']
  },
  {
    path: ['orchestration', 'worker-release'],
    destructive: true,
    summary: 'Release the terminal of one settled supervised worker',
    usage:
      'orca orchestration worker-release --dispatch <dispatch_id> [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'retry-request'],
    notes: [
      'Post-completion cleanup for a settled (succeeded or failed) worker; closes only the exact coordinator-owned agent terminal of that worker.',
      'A settled Dispatch created by orchestration dispatch has no owned terminal resource and is reported retained without process action.',
      "worker-read afterwards reads the worker's own transcript or chat history while it still exists; a worker with none, or whose original is gone, reads as no longer available.",
      "Also closes the startup tabs the worker's start opened, the setup terminal once setup has finished (a failed setup stays open), and terminals its agent created without --keep-open; a setup still running keeps running.",
      'Never closes reused or pre-existing terminals, terminals the user kept open, or unproven identities.',
      'Idempotent: repeating the call reports already_released. Only release_unknown exits 1; retained, release_pending, and already_released exit 0.',
      'On a runtime that advertises orchestration.worker-auto-release.v1, an accepted worker_done already schedules this release about 2 minutes later (autoReleaseAt in worker-show and worker-list); call it only to release sooner or to clear a worker-keep-open. Chat workers follow autoReleaseAt too. autoReleaseAt is absent while its agent works again, and set afresh when it next goes idle.'
    ]
  },
  {
    path: ['orchestration', 'worker-keep-open'],
    summary: 'Keep a worker open after it finishes',
    usage:
      'orca orchestration worker-keep-open --dispatch <dispatch_id> [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'retry-request'],
    notes: [
      'Records a durable user-requested exception; a later explicit worker-release clears it and releases the terminal.',
      'Cancels the automatic release an accepted worker_done schedules; it also works on an active worker, before it reports.',
      'A settled Dispatch created by orchestration dispatch has no owned terminal resource and is reported retained without process action.',
      'Performs no process or filesystem action.'
    ]
  },
  {
    // Old name of worker-keep-open; hidden so it runs for existing scripts but is never suggested.
    path: ['orchestration', 'worker-retain'],
    hidden: true,
    summary: 'Keep a worker open after it finishes (old name of worker-keep-open)',
    usage:
      'orca orchestration worker-retain --dispatch <dispatch_id> [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'retry-request']
  },
  {
    path: ['orchestration', 'worker-list'],
    summary: 'List supervised worker terminal resource accounting',
    usage:
      'orca orchestration worker-list [--run <run_id>] [--terminal-state <active|reclaimable|retained|release_pending|release_unknown|released>] [--cursor <cursor>] [--limit <1-100>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'run',
      'terminal-state',
      'include-remote',
      'on',
      'cursor',
      'limit'
    ],
    notes: [
      'Terminal state is process accounting and is reported separately from Task status; a completed Task can still own a live terminal.',
      'A reclaimable worker with resource.autoReleaseAt is released automatically at that time unless it is reused with worker-start --terminal or kept open (worker-keep-open, worker-start --keep-open, or the user).',
      'Context-only Dispatches created by orchestration dispatch are included as unsupervised with terminal state retained.',
      'Returns at most 100 local rows, newest first, by default. Continue with the opaque nextCursor value unchanged.',
      'Without --run the list is scoped to the Run bound to the calling terminal, and to every Run when there is no binding; the receipt reports which in scope.source (flag, bound, or all).'
    ]
  }
]
