import { LOCAL_AGENTS, type LocalAgent } from '../../../../shared/agent-launch/catalog/local-agents'
import { TUI_AGENT_FAVICON_DOMAINS } from '../../../../shared/agent-launch/catalog/tui-agent-favicon-domains'
import { translate } from '@/i18n/i18n'
import type { AgentCatalogEntry } from './agent-catalog'

export function buildAgentCatalogEntries(): AgentCatalogEntry[] {
  const entries: Record<LocalAgent, AgentCatalogEntry> = {
    claude: {
      id: 'claude',
      label: translate('auto.lib.agent.catalog.0708ed89f1', 'Claude'),
      cmd: 'claude',
      homepageUrl: 'https://code.claude.com/docs'
    },
    codex: {
      id: 'codex',
      label: translate('auto.lib.agent.catalog.760bc6883d', 'Codex'),
      cmd: 'codex',
      homepageUrl: 'https://github.com/openai/codex'
    },
    antigravity: {
      id: 'antigravity',
      label: translate('auto.lib.agent.catalog.691dd11789', 'Antigravity'),
      cmd: 'agy',
      searchAliases: ['agy'],
      homepageUrl: 'https://antigravity.google/docs/getting-started?tab=cli'
    }
  }
  return LOCAL_AGENTS.map((id) => {
    const entry = entries[id]
    const faviconDomain = TUI_AGENT_FAVICON_DOMAINS[id]
    return faviconDomain ? { ...entry, faviconDomain } : entry
  })
}
