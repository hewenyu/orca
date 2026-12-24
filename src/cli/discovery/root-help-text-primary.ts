import { PERSONAL_PHASE1_SURFACES as S } from '../../shared/personal/phase1-surface-policy'

export const ROOT_HELP_TEXT_PRIMARY = [
  'orca',
  '',
  'Usage: orca <command> [options]',
  '',
  'Startup:',
  '  open                      Launch Sunshine and wait for the runtime to be reachable',
  ...(S.remotePairingAndDispatch
    ? ['  serve                     Start a headless Sunshine runtime server']
    : []),
  '  status                    Show app/runtime/graph readiness',
  '',
  'Diagnostics:',
  '  diagnostics memory        Collect a memory snapshot for Sunshine and managed terminals',
  '',
  'Agent Discovery:',
  '  agent-context             Print the machine-readable command schema for agents',
  '',
  'References:',
  "  reference list            List a workspace's linked reviews and issues",
  '  reference add             Attach review or issue URLs to a workspace',
  '  reference remove          Detach review or issue URLs from a workspace',
  S.externalTaskIntegrations
    ? '  reference find            Find workspaces and agents by URL or issue key'
    : '  reference find            Find workspaces and agents by review or issue URL',
  '',
  'Agent Sessions:',
  '  search                    Search the full text of agent sessions on this Sunshine host',
  ...(S.aiProviderAccounts
    ? [
        '',
        'Accounts:',
        '  account add               Add a managed agent account on this Sunshine host',
        '  account list              List managed agent accounts on this Sunshine host',
        '  account select            Select the account new agent launches use',
        '  account rm                Remove a managed agent account and its private data'
      ]
    : []),
  '',
  'Skills:',
  '  skills installed          List installed skill selectors',
  ...(S.orcaCloudAccount
    ? ['  skills share              Publish selected skills behind one unlisted link']
    : []),
  '  skills list               List version-matched skill guides bundled with this Sunshine CLI',
  '  skills get                Print a version-matched skill guide as Markdown',
  '  skills install            Install bundled Sunshine skills globally via the community skills CLI',
  '  skills update             Update Sunshine skills to the version this Sunshine build ships',
  ...(S.orcaCloudAccount
    ? [
        '',
        'Artifacts:',
        '  artifacts                 Publish, list, update, and manage shared Sunshine artifacts'
      ]
    : []),
  ...(S.remotePairingAndDispatch
    ? [
        '',
        'Hosts:',
        '  host list                 List targetable machines and how to name each one',
        '  host rm                   Remove a saved SSH target',
        '',
        'Environments:',
        '  environment add           Save a remote Sunshine runtime from a pairing code',
        '  environment list          List saved remote Sunshine runtimes',
        '  environment show          Show one saved remote Sunshine runtime',
        '  environment rm            Remove a saved remote Sunshine runtime'
      ]
    : []),
  ...(S.mcpManagement
    ? [
        '',
        'MCP servers:',
        '  mcp list                  List the MCP servers configured in Sunshine on the selected host'
      ]
    : []),
  ...(S.plugins
    ? [
        '',
        'Plugins:',
        '  plugin create             Scaffold a plugin from a template',
        '  plugin types              Write TypeScript typings into a plugin folder',
        '  plugin validate           Check a plugin folder, manifest or catalog',
        '  plugin inspect            Show what a plugin would get and its content hash',
        '  plugin release-entry      Print the catalog release entry for HEAD',
        "  plugin test               Run a plugin's tests on this machine, unsandboxed",
        '  plugin check              Validate, then render each panel on this machine, unsandboxed',
        '  plugin list               List plugins on the Sunshine host',
        "  plugin logs               Print a plugin's recent log lines",
        '  plugin install            Install from a catalog, Git repo or folder (code needs --approve)',
        '  plugin update             Update one plugin or --all (new access needs --approve)',
        '  plugin uninstall          Remove an installed plugin',
        '  plugin catalog            List, add (needs --approve) or remove plugin catalogs',
        '  plugin enable             Enable a plugin (code needs --approve)',
        '  plugin disable            Disable a plugin',
        '  plugin system on|off      Turn plugins on or off for the Sunshine host',
        "  plugin restart            Restart a plugin's worker",
        "  plugin open               Show a plugin's panel or editor in Sunshine",
        '  plugin shot               Save a PNG of a plugin panel as Sunshine draws it',
        '  plugin dev watch          Load a folder, stream its logs and reloads',
        '  plugin dev load           Load a plugin folder for development',
        '  plugin dev reload         Reload development plugins',
        "  plugin dev inspect        Open DevTools for a plugin's open frames",
        "  plugin dev emit           Fire a test event at a dev plugin's worker",
        "  plugin dev hook           Run a hook through a dev plugin's worker",
        "  plugin dev request        Call a dev plugin's worker handler like a panel",
        '  plugin dev unload         Remove a development folder'
      ]
    : []),
  ...(S.remotePairingAndDispatch
    ? [
        '',
        'Environment Recipes:',
        '  vm recipe doctor          Validate a per-workspace environment recipe',
        '  vm env doctor             Check that this environment can run agents'
      ]
    : []),
  ...(S.automations
    ? [
        '',
        'Automations:',
        '  automations list          List scheduled Sunshine automations',
        '  automations show          Show one Sunshine automation',
        '  automations create        Create a scheduled Sunshine automation',
        '  automations edit          Edit a Sunshine automation',
        '  automations remove        Remove a Sunshine automation and its run history',
        '  automations run           Run a Sunshine automation now',
        '  automations runs          List automation run history',
        '  automations cancel-run    Cancel an automation run Sunshine still shows as running'
      ]
    : []),
  ...(S.bots
    ? [
        '',
        'Bots:',
        '  bot reply                 Answer, as the bot, where this run was woken',
        '  bot connectors            Show which tool each service uses and whether it is signed in',
        '  slack find|check          Find a Slack channel by name or link; check the bot is in it',
        '  slack read|post|react     Read, post or react in Slack as this bot',
        '  google status|connect     Connect Google on this computer; see which services work',
        '  gmail search|read         Find and read mail as the connected Google account',
        '  gmail draft|send          Draft mail (new, reply, forward); send a draft',
        '  gmail archive|label       Tidy mail: archive, label, mark-read',
        '  calendar list|get         Events (today and tomorrow by default) and one in full',
        '  calendar create|update    Change events; delete cancels, respond answers invites',
        '  calendar suggest-time     Free times for you and other people',
        '  contacts find             Look a person’s email up by name',
        '  drive search|read|upload  Find, read, upload, file and share Drive files',
        '  docs read|replace|comment Read a Doc; edit it directly or as suggestions',
        '  sheets read|write|upsert  Read and write Google Sheets cells'
      ]
    : []),
  '',
  'Projects:',
  '  project list              List durable projects known to Sunshine',
  '  project setups            List local project setups',
  '  project setup-existing-folder Make a project available locally by importing an existing folder',
  '  project setup-clone       Make a project available locally by cloning a repository',
  ...(S.remotePairingAndDispatch
    ? [
        '  project setup-create      Create independent project host setup metadata',
        '  project setup-update      Update project host setup metadata',
        '  project setup-delete      Remove a project host setup'
      ]
    : []),
  '',
  'Repos:',
  '  repo list                 List repos registered in Sunshine',
  '  repo add                  Add a project to Sunshine by filesystem path',
  '  repo show                 Show one registered repo',
  S.embeddedBrowser
    ? "  repo set                  Set a repo's non-Sunshine worktree visibility or browser profile"
    : "  repo set                  Set a repo's non-Sunshine worktree visibility",
  "  repo hide                 Hide a project from Sunshine's sidebar",
  "  repo unhide               Show a hidden project in Sunshine's sidebar again",
  "  repo set-base-ref         Set the repo's default base ref for future worktrees",
  '  repo search-refs          Search branch/tag refs within a repo',
  '',
  'Worktrees:',
  '  worktree list             List Sunshine-managed worktrees',
  '  worktree show             Show one worktree',
  S.remotePairingAndDispatch
    ? '  worktree activate         Ask its host to open a worktree, waking a sleeping recipe VM'
    : '  worktree activate         Ask Sunshine to open a worktree',
  '  worktree current          Show the Sunshine-managed worktree for the current directory',
  '  worktree create           Create a new Sunshine-managed worktree',
  '  worktree set              Update Sunshine metadata for a worktree',
  '  worktree rm               Remove a worktree from Sunshine and git',
  '  worktree ps               Show a compact orchestration summary across worktrees',
  '  ports                     List the listening ports Sunshine detected for a workspace',
  '',
  'Workspace Cleanup:',
  '  workspace cleanup preview Show what the cleanup rules would remove now',
  '  workspace cleanup run     Run the cleanup rules now',
  '  workspace cleanup report  Show the last cleanup runs',
  '  workspace cleanup rules   Read host-wide cleanup rules; rules set toggles one rule',
  '',
  'Agents:',
  '  agent launch              Start an agent in a worktree, as a chat or terminal per your settings',
  '  agent installed           List agent CLIs installed on this host, with their --agent IDs',
  '  agent models              List provider model IDs for --model in agent launch and worker-start',
  '  agent list                List open agents, chats and terminals, with their Sunshine session IDs',
  '  agent show                Show where an agent is open, by its Sunshine session ID',
  '  agent read                Read what an agent said, by its Sunshine session ID',
  S.workerToWorkerChat
    ? '  agent send                Send a message to a chat agent, by its Sunshine session ID'
    : '  agent send                Send a message to a chat agent, by its Sunshine session ID (operator / Layer 1)',
  '  agent wait                Wait for the turn that took an agent send to end',
  '  agent hooks               Inspect and toggle Sunshine agent lifecycle hooks',
  ...(S.claudeAgentTeams
    ? ['  claude-teams              Start Claude Code Agent Teams in the current Sunshine terminal']
    : []),
  ...(S.bots ? ['', 'Chats:', '  chat rename               Rename a chat tab'] : []),
  '',
  'Files:',
  '  file open                 Open a file as a tab, view stays put (--focus brings you to it)',
  '  file diff                 Open a file diff as a tab, view stays put (--focus brings you to it)',
  '  file open-changed         Open changed files as tabs, view stays put (--focus brings you there)',
  '',
  'Terminals:',
  '  terminal list             List live Sunshine-managed terminals',
  '  terminal show             Show terminal metadata and preview',
  '  terminal read             Read bounded terminal output',
  '  terminal send             Send input to a live terminal',
  '  terminal wait             Wait for a terminal condition (exit, tui-idle)',
  '  terminal create           Create a terminal session in a worktree',
  '  terminal rename           Set or clear the title of a terminal tab',
  '  terminal set-pane-title   Set or clear the title of one terminal pane',
  '  terminal split            Split an existing terminal pane',
  '  terminal switch           Ask Sunshine to show a terminal tab',
  '  terminal focus            Alias for terminal switch',
  '  terminal close            Close one terminal, its whole tab with --tab, or all in a worktree',
  '',
  'Orchestration:',
  '  orchestration run-create  Create and bind a lightweight orchestration Run',
  '  orchestration run-use     Resume coordinating a Run (Layer 1 only; workers never use this)',
  "  orchestration run-current Show this coordinator's bound Run",
  '  orchestration run-list    List lightweight orchestration Runs',
  '  orchestration run-show    Show one lightweight orchestration Run',
  '  orchestration send        Ask, hand off or escalate to another agent (wakes it)',
  '  orchestration check       Check the bound Run mailbox',
  '  orchestration ask         Ask the coordinator a question',
  '  orchestration reply       Reply to a message',
  '  orchestration inbox       Show messages across recipients, or one Run with --run',
  '  orchestration task-create Create an orchestration task',
  '  orchestration task-list   List orchestration tasks',
  '  orchestration task-update Update a task status or passive worker note',
  '  orchestration dispatch    Dispatch a task to a terminal',
  '  orchestration dispatch-show Show dispatch context for a task',
  '  orchestration brief       Print the full dispatch brief for a Dispatch',
  S.remotePairingAndDispatch
    ? '  orchestration worker-start Start a supervised worker locally or on a connected Sunshine server'
    : '  orchestration worker-start Start a local supervised Layer 2 worker (strict two-layer orchestration)',
  '  orchestration worker-show Inspect one supervised worker',
  '  orchestration worker-read Read bounded output from one supervised worker',
  S.nestedLayer3Orchestration
    ? '  orchestration worker-stop Fence one Dispatch; stop its supervised worker and its helpers'
    : '  orchestration worker-stop Fence one Dispatch and stop its supervised worker',
  '  orchestration worker-abandon Fence an uncertain worker without claiming it stopped',
  "  orchestration worker-release Release a settled worker's terminal after archiving its output",
  '  orchestration worker-keep-open Keep a worker open after it finishes',
  '  orchestration worker-list Report worker terminal resource accounting',
  '  orchestration gate-create Create a decision gate blocking a task',
  '  orchestration gate-resolve Resolve a pending decision gate',
  '  orchestration gate-list   List decision gates',
  '  orchestration reset       Reset orchestration state',
  ...(S.computerUse
    ? [
        '',
        'Computer Use:',
        '  computer capabilities     Show computer-use provider capabilities',
        '  computer permissions      Show or open computer-use permission setup',
        '  computer list-apps        List running apps available to computer-use',
        '  computer launch-app       Start a closed app without taking the foreground',
        '  computer list-windows     List visible windows for a target app',
        '  computer get-app-state    Capture a compact accessibility snapshot of an app',
        '  computer wait             Wait until an app shows text, enables a control, or opens a window',
        '  computer click            Click an app element or window coordinate',
        '  computer perform-secondary-action Run an advertised accessibility action',
        '  computer scroll           Scroll an app element',
        '  computer drag             Drag between app elements or window coordinates',
        '  computer type-text        Type literal text at the current app focus or into an element',
        '  computer press-key        Press a single key such as Return or Escape',
        '  computer hotkey           Press a shortcut combination such as CmdOrCtrl+A',
        '  computer paste-text       Paste text through the native clipboard path',
        '  computer set-value        Set the value of a settable app element'
      ]
    : []),
  ...(S.externalTaskIntegrations
    ? [
        '',
        'Linear:',
        '  linear                    Read and write Linear issues for agents',
        '',
        'Jira:',
        '  jira                      Read and write Jira issues for agents'
      ]
    : [])
].join('\n')
