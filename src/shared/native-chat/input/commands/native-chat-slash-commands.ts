// Share pure slash-command data across desktop/mobile without DOM/RN dependencies or mirrored catalogs.

import type { AgentSessionSlashCommand } from '../../../agent-session/agent-session-wire'
import type { AgentType } from '../../../agent-status/contracts/agent-status-types'

/** Terminal replies: composer answers locally without sending; transcript surfaces an agent-written row; absent means terminal/effect-only feedback. */
export type NativeChatCommandReply = 'composer' | 'transcript'

export type SlashCommandSuggestion = {
  /** The command token without its leading slash, e.g. `clear`. */
  name: string
  /** Optional one-line description for the suggestion row. */
  description?: string
  /** Provider-authored argument sketch, e.g. `<objective>`. */
  argumentHint?: string
  /** Other lowercase names the picker finds it by, matched like the name in every language. */
  aliases?: readonly string[]
  kindUnspecified?: true
  builtin?: true
  /** Declared only on curated rows; a surface that cannot show the reply drops the row. */
  reply?: NativeChatCommandReply
  /** The desktop chat runs it itself: it hides an agent command of the same name, never a skill. */
  orcaOwned?: true
  /** Sent bare, it opens a TUI screen the chat cannot show, so a terminal-backed chat switches to Terminal. */
  opensInTerminal?: true
}

// Curated stable commands: CLIs provide no machine-readable catalog.

const COMMON_COMMANDS: readonly SlashCommandSuggestion[] = [
  { name: 'clear', description: 'Clear the conversation' },
  { name: 'help', description: 'Show available commands' }
]

const CLAUDE_COMMANDS: readonly SlashCommandSuggestion[] = [
  { name: 'clear', description: 'Clear conversation history' },
  { name: 'compact', description: 'Summarize and compact the conversation' },
  { name: 'init', description: 'Initialize a CLAUDE.md' },
  { name: 'review', description: 'Review the current changes' },
  { name: 'config', description: 'Open settings in Terminal', opensInTerminal: true },
  { name: 'help', description: 'Show help in Terminal', opensInTerminal: true }
]

const CODEX_COMMANDS: readonly SlashCommandSuggestion[] = [
  { name: 'model', description: 'Choose the model and reasoning effort' },
  { name: 'ide', description: 'Include IDE context' },
  { name: 'permissions', description: 'Choose what Codex is allowed to do', opensInTerminal: true },
  { name: 'keymap', description: 'Remap TUI shortcuts', opensInTerminal: true },
  { name: 'vim', description: 'Toggle Vim mode' },
  { name: 'experimental', description: 'Toggle experimental features', opensInTerminal: true },
  { name: 'approve', description: 'Approve one auto-review retry' },
  { name: 'memories', description: 'Configure memory use', opensInTerminal: true },
  { name: 'skills', description: 'Manage and use skills', opensInTerminal: true },
  { name: 'import', description: 'Import setup from Claude Code' },
  { name: 'hooks', description: 'View lifecycle hooks' },
  { name: 'review', description: 'Review the current changes', opensInTerminal: true },
  { name: 'rename', description: 'Rename the current thread', opensInTerminal: true },
  { name: 'new', description: 'Start a new chat' },
  { name: 'archive', description: 'Archive this session and exit' },
  { name: 'delete', description: 'Delete this session and exit' },
  { name: 'resume', description: 'Resume a saved chat', opensInTerminal: true },
  { name: 'fork', description: 'Fork the current chat' },
  { name: 'app', description: 'Continue in Codex Desktop' },
  { name: 'init', description: 'Create an AGENTS.md file' },
  { name: 'compact', description: 'Compact the conversation' },
  { name: 'plan', description: 'Switch to Plan mode' },
  { name: 'goal', description: 'Set or view the goal' },
  { name: 'agent', description: 'Switch the active agent thread' },
  { name: 'side', description: 'Start a side conversation' },
  { name: 'copy', description: 'Copy the last response as markdown' },
  { name: 'raw', description: 'Toggle raw scrollback mode' },
  { name: 'diff', description: 'Show the working diff' },
  { name: 'mention', description: 'Mention a file' },
  { name: 'title', description: 'Configure the terminal title', opensInTerminal: true },
  { name: 'statusline', description: 'Configure the status line', opensInTerminal: true },
  { name: 'theme', description: 'Choose a syntax highlighting theme', opensInTerminal: true },
  { name: 'pets', description: 'Choose or hide the terminal pet', opensInTerminal: true },
  { name: 'plugins', description: 'Browse plugins', opensInTerminal: true },
  { name: 'exit', description: 'Exit Codex' },
  { name: 'ps', description: 'List background terminals' },
  { name: 'stop', description: 'Stop all background terminals' },
  { name: 'clear', description: 'Clear the terminal and start a new chat' },
  { name: 'personality', description: 'Choose a communication style' },
  { name: 'subagents', description: 'Switch the active agent thread', opensInTerminal: true }
]

const COMMANDS_BY_AGENT: Partial<Record<AgentType, readonly SlashCommandSuggestion[]>> = {
  claude: [
    ...CLAUDE_COMMANDS,
    { name: 'resume', description: 'Resume a saved chat', opensInTerminal: true }
  ],
  codex: CODEX_COMMANDS
}

/** Known slash commands for an agent, falling back to a small common set so the
 *  `/` menu is never empty for a recognized agent. */
export function getAgentSlashCommands(agent: AgentType): readonly SlashCommandSuggestion[] {
  return COMMANDS_BY_AGENT[agent] ?? COMMON_COMMANDS
}

/** Session reports own command presence/descriptions; curated rows fill missing prose. Exclude skills into their own picker group. */
export function sessionSlashCommandSuggestions(
  agent: AgentType,
  reported: readonly AgentSessionSlashCommand[]
): readonly SlashCommandSuggestion[] {
  const described = new Map(
    getAgentSlashCommands(agent).map((command) => [command.name, command.description])
  )
  return reported
    .filter((entry) => !isSessionSkill(entry, agent) && !isManagementCommand(entry.name))
    .map((entry) => {
      const description = entry.description ?? described.get(entry.name)
      return {
        name: entry.name,
        ...(description ? { description } : {}),
        ...(entry.argumentHint ? { argumentHint: entry.argumentHint } : {}),
        ...(entry.kindUnspecified ? { kindUnspecified: true as const } : {}),
        ...(entry.builtin ? { builtin: true as const } : {})
      }
    })
}

export type NativeChatSessionSkill = Pick<
  AgentSessionSlashCommand,
  'name' | 'description' | 'path' | 'argumentHint' | 'unavailableReason' | 'mcp'
>

// Harnesses can advertise built-ins again after startup. Keep user input and local CLI behavior intact.
function isManagementCommand(name: string): boolean {
  return /^\/?(?:accounts?|auth|billing|cost|credits?|feedback|log[-_]?(?:in|out)|mcps?|quota|rate[-_]?limits?|sign[-_]?(?:in|out)|status|upgrade|usage)(?:\s|$)/i.test(
    name.trim()
  )
}

function isSessionSkill(entry: AgentSessionSlashCommand, agent?: AgentType): boolean {
  return (
    entry.kind === 'skill' ||
    (agent === 'omp' && entry.name.startsWith('skill:') && entry.name.length > 'skill:'.length)
  )
}

export function sessionReportedSkills(
  reported: readonly AgentSessionSlashCommand[],
  agent?: AgentType
): readonly NativeChatSessionSkill[] {
  return reported.flatMap((entry) =>
    isSessionSkill(entry, agent) && !isManagementCommand(entry.name)
      ? [
          {
            name: entry.name,
            ...(entry.description ? { description: entry.description } : {}),
            ...(entry.path ? { path: entry.path } : {}),
            ...(entry.argumentHint ? { argumentHint: entry.argumentHint } : {}),
            ...(entry.unavailableReason ? { unavailableReason: entry.unavailableReason } : {}),
            ...(entry.mcp ? { mcp: true as const } : {})
          }
        ]
      : []
  )
}

/** Slash drafts are TUI controls; suppress optimistic user bubbles for them. */
export function isSlashCommandDraft(draft: string): boolean {
  return draft.trimStart().startsWith('/')
}

/** Case-insensitive prefix matching; empty query opens the full command list. */
export function filterSlashCommands(
  commands: readonly SlashCommandSuggestion[],
  query: string
): SlashCommandSuggestion[] {
  const normalized = query.toLowerCase()
  if (normalized === '') {
    return [...commands]
  }
  return commands.filter((command) => command.name.toLowerCase().startsWith(normalized))
}

/** Tab completion keeps a trailing argument space. */
export function applySlashSuggestion(command: SlashCommandSuggestion): string {
  return `/${command.name} `
}

/** Enter dispatch omits the trailing completion space. */
export function slashCommandDispatchText(command: SlashCommandSuggestion): string {
  return `/${command.name}`
}

export type NativeChatSendClassification = 'chat' | 'command' | 'unknown-token'

export function classifyNativeChatSend(
  draft: string,
  commands: readonly SlashCommandSuggestion[],
  pickerSkillOriginToken: string | null,
  skillPrefix: '/' | '$' | null
): NativeChatSendClassification {
  // TUIs dispatch only line-leading tokens; trimming whitespace would claim commands the agent received as prose.
  const firstToken = draft.split(/\s/, 1)[0] ?? ''
  if (pickerSkillOriginToken && firstToken === pickerSkillOriginToken) {
    return 'chat'
  }
  if (commands.some((command) => firstToken === `/${command.name}`)) {
    return 'command'
  }
  if (firstToken.startsWith('/')) {
    return 'unknown-token'
  }
  // $ is Codex grammar only; other agents’ $PATH-like tokens remain prose with bubbles/attachments.
  if (skillPrefix === '$' && firstToken.startsWith('$')) {
    return 'unknown-token'
  }
  return 'chat'
}
