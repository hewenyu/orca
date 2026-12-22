import type { LocalAgent } from '../../agent-launch/catalog/local-agents'

export const SKILLS_CLI_AGENT_KEY_BY_TUI_AGENT = {
  claude: 'claude-code',
  codex: 'codex',
  antigravity: 'antigravity'
} satisfies Record<LocalAgent, string>
