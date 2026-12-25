import { DEFAULT_AGENT_SLOTS } from '../../../../src/shared/personal/agent-slots'
import { buildBuiltInSlotRoleDefaults } from '../../../../src/shared/personal/legacy-default-slot-migrations'
import { tr } from '../../i18n/language'
import { roles } from '../../ui/roles.generated'
import type { Slot } from './roster'

const originals = buildBuiltInSlotRoleDefaults(DEFAULT_AGENT_SLOTS)
const keys = {
  'agy-leader': ['projectLeader', 'generalWorker'],
  'agy-dictator': ['projectLeader', 'generalWorker'],
  'codex-auditor': ['auditLeader', 'codeAuditWorker'],
  'claude-engineer': ['fullStackLeader', 'fullStackWorker'],
  'claude-executor': ['fullStackLeader', 'fullStackWorker']
} as const
function builtin(id: string): id is keyof typeof keys {
  return Object.hasOwn(keys, id)
}

export function display(slot: Slot) {
  const base = originals.get(slot.id)?.[slot.role]
  if (!base || !builtin(slot.id)) {
    return slot
  }
  const key = keys[slot.id][slot.role === 'leader' ? 0 : 1]
  return {
    ...slot,
    name: slot.name === base.name ? tr(roles[`${key}Name`]) : slot.name,
    responsibilities:
      slot.responsibilities === base.responsibilities
        ? tr(roles[`${key}Responsibilities`])
        : slot.responsibilities
  }
}
