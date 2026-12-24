import {
  KEYBINDING_DEFINITIONS,
  agentTabActionId
} from '../../../../../shared/keybindings/definitions'
import type {
  KeybindingActionId,
  KeybindingDefinition
} from '../../../../../shared/keybindings/types'
import { normalizeDisabledTuiAgents } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { localizeKeybindingDefinition } from './keybinding-title-copy'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

export type ShortcutGroup = {
  title: string
  items: KeybindingDefinition[]
}

export const EMPTY_DISABLED_TUI_AGENTS: readonly TuiAgent[] = []

export function disabledAgentTabActionIds(
  disabledTuiAgents: readonly TuiAgent[]
): KeybindingActionId[] {
  return normalizeDisabledTuiAgents(disabledTuiAgents).map((agent) => agentTabActionId(agent))
}

export function groupDefinitions(
  disabledTuiAgents: readonly TuiAgent[],
  additionalDefinitions: readonly KeybindingDefinition[] = [],
  inactiveActionIds: readonly KeybindingActionId[] = []
): ShortcutGroup[] {
  // Hide bindings that cannot fire: disabled agents' launches and inactive actions.
  const hiddenAgentActionIds = new Set<KeybindingActionId>([
    ...disabledAgentTabActionIds(disabledTuiAgents),
    ...inactiveActionIds
  ])
  const groups = new Map<string, KeybindingDefinition[]>()
  for (const definition of [...KEYBINDING_DEFINITIONS, ...additionalDefinitions]) {
    if (
      hiddenAgentActionIds.has(definition.id) ||
      (!PERSONAL_PHASE1_SURFACES.plugins && definition.id === 'view.plugins') ||
      (!PERSONAL_PHASE1_SURFACES.bots && definition.id.startsWith('botItem.'))
    ) {
      continue
    }
    const localized = localizeKeybindingDefinition(definition)
    groups.set(localized.group, [...(groups.get(localized.group) ?? []), localized])
  }
  return Array.from(groups.entries()).map(([title, items]) => ({ title, items }))
}
