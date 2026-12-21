import { describe, expect, it } from 'vitest'
import { ALL_TUI_AGENTS } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { TUI_AGENT_AUTO_PICK_ORDER } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { buildAgentCatalogEntries } from './agent-catalog-entries'

describe('agent launcher order', () => {
  it('lists only the 3 supported Orca Personal agents once, Antigravity right below Codex', () => {
    expect(TUI_AGENT_AUTO_PICK_ORDER).toEqual(['claude', 'codex', 'antigravity'])
    expect([...TUI_AGENT_AUTO_PICK_ORDER].sort()).toEqual([...ALL_TUI_AGENTS].sort())
    expect(buildAgentCatalogEntries().map((entry) => entry.id)).toEqual([
      ...TUI_AGENT_AUTO_PICK_ORDER
    ])
  })
})
