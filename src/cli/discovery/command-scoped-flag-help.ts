import { COMPUTER_WAIT_DEFAULT_TIMEOUT_MS } from '../../shared/computer/computer-wait-timeout'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'

// File focus differs from terminal create's shared --focus help.
const FILE_OPEN_FOCUS_HELP =
  "--focus                Bring the user to the file (switches Orca's window to its worktree)"

const BOT_ITEM_TITLE_HELP = "--title <text>         The item's title"

const BOT_ITEM_FORCE_HELP =
  '--force                Close the item even if an open or draft PR, live worker or active wait is linked'

const AGENT_ID_FLAG_HELP =
  "--id <id>              The agent's orca_session_id: ID; also accepted positionally"

const SKILLS_FORCE_FLAG_HELP =
  '--force                Replace skipped copies where possible, moving each to ~/.agents/.orca-skill-backups first.'

const COMMAND_SCOPED_FLAG_HELP: Record<string, Record<string, string>> = {
  ...(PERSONAL_PHASE1_SURFACES.bots
    ? {
        'bot google-setup start': {
          mode: PERSONAL_PHASE1_SURFACES.embeddedBrowser
            ? '--mode <mode>          Setup path: do-it-for-me, guide-here, or guide-browser'
            : '--mode <mode>          Setup path (guide-browser)'
        },
        'bot item add': {
          title: BOT_ITEM_TITLE_HELP,
          for: '--for bot:<name>       Make the item for another bot'
        },
        'bot item set': {
          title: BOT_ITEM_TITLE_HELP,
          comment: '--comment <text>       Add a comment with this change',
          'expected-version':
            '--expected-version <n> Only write if the item is still at this version',
          force:
            '--force                Close the item even if open work is linked (with --status done or canceled)'
        },
        'bot item comment': { text: "--text <text>          The comment's text" },
        'bot item done': { force: BOT_ITEM_FORCE_HELP },
        'bot item cancel': { force: BOT_ITEM_FORCE_HELP },
        'bot item link': { ref: '--ref <ref>            A worker, PR, URL or file to link' },
        'bot item list': { cursor: '--cursor <c>           Cursor printed with the previous page' }
      }
    : {}),
  'agent list': {
    state: '--state <state>        Only agents in this state: working, blocked, waiting or done'
  },
  'agent show': { id: AGENT_ID_FLAG_HELP },
  'agent read': {
    id: AGENT_ID_FLAG_HELP,
    limit: '--limit <n>            Newest entries to return (default 20, at most 100)'
  },
  'agent send': {
    id: AGENT_ID_FLAG_HELP,
    text: '--text <text>          The message to send',
    now: '--now                  Steer the running turn instead of queueing behind it',
    'retry-request':
      '--retry-request <id>   Replay the send with this request ID; never sends twice'
  },
  'agent wait': {
    'request-id': '--request-id <id>      The request ID `orca agent send` printed',
    timeout: '--timeout <seconds>    How long to wait (default 60, at most 600)'
  },
  'reference add': {
    url: PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? '--url <url-or-jira-key> Full review/issue URL or Jira key; use positionals or repeated --url'
      : '--url <url>            Full review or issue URL; use positionals or repeated --url',
    ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? {
          'reference-site':
            '--reference-site <id> Jira site for bare keys; see orca jira connection'
        }
      : {})
  },
  'reference remove': {
    url: '--url <url>            Full review or issue URL; pass all URLs positionally or all as repeated --url',
    key: '--key <key>            Opaque key from reference list; repeat for several'
  },
  ...(PERSONAL_PHASE1_SURFACES.computerUse
    ? {
        'computer get-app-state': {
          'element-index':
            '--element-index <n>   Read only this element and its descendants, including any the window snapshot cut off',
          query:
            '--query <text>        Show only elements whose line contains this text, with their ancestors'
        },
        'computer launch-app': {
          activate: '--activate            Start the app in front; only when the user asked for it'
        },
        'computer wait': {
          text: '--text <text>          Wait until an element line contains this text',
          enabled:
            '--enabled <text>       Wait until elements containing this text exist and none is disabled',
          'window-title':
            "--window-title <text>  Wait until one of the app's windows has this in its title",
          timeout: `--timeout <ms>         How long to wait before failing with wait_timeout (default ${COMPUTER_WAIT_DEFAULT_TIMEOUT_MS})`
        }
      }
    : {}),
  'reference find': {
    query: PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? '--query <url-or-key>   Full URL or native issue key such as STA-1234'
      : '--query <url-or-key>   Full review or issue URL, or native issue key',
    repo: '--repo <selector>      Filter by workspace repository membership',
    'include-archived': '--include-archived     Include archived workspaces',
    limit: '--limit <n>            Maximum matching workspaces (default 50)'
  },
  'worktree create': {
    branch: '--branch <name>        Git branch name to use instead of the prefixed default',
    reference: PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? '--reference <url-or-jira-key> Attach an issue/review URL or Jira key; repeat for several'
      : '--reference <url>      Attach an issue or review URL; repeat for several',
    ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? {
          'reference-site':
            '--reference-site <id> Jira site for bare keys; see orca jira connection'
        }
      : {}),
    pr: '--pr <number>          Linked GitHub pull request number',
    'gitlab-issue': '--gitlab-issue <number|url> Linked GitLab issue in the source project',
    'gitlab-mr': '--gitlab-mr <number|url> Linked GitLab merge request in the source project',
    project:
      '--project <id-or-name> Create on a ready host setup of this project instead of naming --repo',
    ...(PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? {
          host: '--host <host>          Host for --project or --project-host-setup when it is set up on more than one host'
        }
      : {}),
    'project-host-setup':
      '--project-host-setup <id> Create on this project host setup (see orca project setups)',
    'run-hooks':
      '--run-hooks            Legacy alias for --setup run that also reveals the worktree'
  },
  'skills get': {
    full: '--full                 Print the full guide with bundled references',
    reference: '--reference <name>     Print one bundled reference by name',
    references: '--references           List the bundled reference names for a topic'
  },
  ...(PERSONAL_PHASE1_SURFACES.plugins
    ? {
        'plugin create': {
          template: '--template <name>      Template to scaffold from (see Usage)',
          publisher: '--publisher <name>     Repository owner; only for Orca older than 1.4.246',
          id: '--id <id>              Plugin id (default: the folder name)',
          name: '--name <display name>  Plugin name shown in Orca'
        }
      }
    : {}),
  ...(PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
    ? {
        serve: {
          force:
            '--force                Try to start anyway when serve refuses because an earlier start failed (see Notes)'
        }
      }
    : {}),
  'project setup-delete': {
    force:
      '--force                Remove the setup even if the project has open terminals or saved workspace details'
  },
  'file open': {
    line: '--line <n>             Cursor line (1-based)',
    column: '--column <n>           Cursor column (1-based; requires --line)',
    focus: FILE_OPEN_FOCUS_HELP
  },
  'file diff': {
    focus: FILE_OPEN_FOCUS_HELP
  },
  'file open-changed': {
    focus: FILE_OPEN_FOCUS_HELP
  },
  'skills install': {
    agent: '--agent <names>        Comma-separated install targets; default is detected agents',
    force: SKILLS_FORCE_FLAG_HELP
  },
  'skills update': {
    force: SKILLS_FORCE_FLAG_HELP
  },
  'terminal wait': {
    for: '--for exit|tui-idle    Wait condition to satisfy'
  },
  ...(PERSONAL_PHASE1_SURFACES.automations
    ? {
        'automations watch-pr': {
          for: '--for <length>         Deadline this long from now, like 45m, 2h or 1h30m, up to a year (default 2h; not with --by)'
        }
      }
    : {}),
  'orchestration check': {
    format: '--format               Also render the returned rows as local text'
  },
  'orchestration send': {
    to: PERSONAL_PHASE1_SURFACES.bots
      ? PERSONAL_PHASE1_SURFACES.workerToWorkerChat
        ? '--to <address>         Recipient: run:<id>, dispatch:<id>, bot:<name>, @group, term_..., or orca_session_id:... (workers default to coordinator)'
        : '--to <address>         Recipient: run:<id>, dispatch:<id>, bot:<name>, @group, term_..., or orca_session_id:... (workers default to coordinator; worker-to-worker chat is disabled)'
      : PERSONAL_PHASE1_SURFACES.workerToWorkerChat
        ? '--to <address>         Recipient: run:<id>, dispatch:<id>, @group, term_..., or orca_session_id:... (workers default to coordinator)'
        : '--to <address>         Recipient: run:<id>, dispatch:<id>, @group, term_..., or orca_session_id:... (workers default to coordinator; worker-to-worker chat is disabled)',
    ...(PERSONAL_PHASE1_SURFACES.bots
      ? {
          chat: '--chat <id|new>        With --to bot:<name>, land in that chat, or new to start one, which needs --type handoff or --type question (default: Home Chat)',
          item: '--item <n>             With --to bot:<name>, target the chat owning item <n>; with a finished dispatch, start a follow-up for it',
          file: '--file <path>          With --to bot:<name> --item <n>, send this file too (repeatable; not with --type status)'
        }
      : {}),
    for: '--for <message_id>     With --to dispatch:<id>, link the worker to a question you are directing it to answer',
    ...(PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? {
          on: '--on <server>          Mail a terminal, chat agent or bot:<name> on a paired Orca server (do not use --environment)',
          'on-client': '--on-client <computer> Mail a bot on a paired computer'
        }
      : {}),
    run: '--run <run_id>         Run ID when not inferred from caller or recipient',
    subject: '--subject <text>       Message subject (required)',
    body: '--body <text>          Message body text',
    'body-file':
      '--body-file <path|->   Read message body from a file or stdin (avoids shell quoting)',
    type: PERSONAL_PHASE1_SURFACES.bots
      ? PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
        ? '--type <type>          status (default, except --to bot:<name> without --on or --on-client, which needs an explicit --type handoff, question or status), dispatch, worker_done, merge_ready, escalation, handoff, decision_gate, or question'
        : '--type <type>          status (default, except --to bot:<name>, which needs an explicit --type handoff, question or status), dispatch, worker_done, merge_ready, escalation, handoff, decision_gate, or question'
      : '--type <type>          status (default), dispatch, worker_done, merge_ready, escalation, handoff, decision_gate, or question',
    priority: '--priority <level>     Message priority: normal, high, or urgent',
    delivery:
      '--delivery <queue|immediate> Default: queue; immediate refuses busy, held, or settled local workers',
    'thread-id': '--thread-id <id>       Thread or parent message ID',
    payload:
      '--payload <json>       Raw structured payload JSON (prefer --task-id/--dispatch-id/--outcome)',
    'dispatch-capability': '--dispatch-capability <token> Dispatch capability token (legacy hosts)',
    outcome: '--outcome <result>     Required with --type worker_done: succeeded or failed'
  },
  'orchestration dispatch-show': {
    from: '--from <handle>        Coordinator handle the --preamble preview names (defaults to this chat or terminal)'
  },
  'orchestration worker-start': {
    for: '--for <message_id>     Link the worker to a question you are starting it to answer',
    'retry-of':
      '--retry-of <dispatch_id> Retry a failed Dispatch in its workspace unless --worktree or --terminal is set'
  },
  'orchestration run-show': {
    removed: '--removed              List the Tasks, Dispatches and workers removed from this Run',
    cursor: '--cursor <cursor>      Cursor printed by the previous page of removed work'
  },
  'worktree rm': {
    force:
      '--force                Remove anyway: discards uncommitted and untracked files and unpushed submodule work, deletes a folder Git no longer tracks, and continues even if Orca cannot prove that stopped terminals and agent sessions exited; does not force branch deletion',
    'delete-branch':
      '--delete-branch        Also delete the local branch, only when Orca proves it is merged',
    'run-hooks': "--run-hooks            Run the repo's orca.yaml archive hook before removing",
    'allow-failed-archive-hook':
      '--allow-failed-archive-hook Remove anyway after the archive hook failed (requires --run-hooks)'
  },
  'worktree set': {
    unread: '--unread               Mark the workspace unread in the sidebar',
    read: '--read                 Mark the workspace read, clearing the unread dot'
  },
  search: {
    query: '--query <text>         Search text; also accepted as the positional argument',
    scope: '--scope <corpus>       conversation (user and assistant turns) or all (default)',
    fresh: '--fresh                Wait up to 5s for the host to reconcile its index first',
    limit: '--limit <n>            Hits per page (default 20, maximum 100)',
    cursor: '--cursor <cursor>      Opaque cursor printed by the previous page of this search',
    agent: '--agent <id>           Restrict to one agent; repeat for several',
    path: '--path <path>          Restrict to an execution-host path; repeat for several',
    since: '--since <iso>          Only sessions updated at or after this ISO 8601 timestamp',
    sort: '--sort <order>         relevance (default) or newest',
    debug: '--debug                Include the planner route the host used',
    'index-status': '--index-status         Report the index instead of searching'
  },
  ports: {
    all: '--all                  List every listener on the workspace host, not just this workspace'
  }
}

export function formatCommandScopedFlagHelp(command: string, flag: string): string | undefined {
  return COMMAND_SCOPED_FLAG_HELP[command]?.[flag]
}
