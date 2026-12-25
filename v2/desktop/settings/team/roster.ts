import { computed, signal } from 'nsh'
import {
  AgentSlotSchema,
  normalizeAgentSlots,
  removeAgentSlot,
  setLeaderSlot,
  upsertAgentSlot,
  type NormalizedAgentSlot as Slot
} from '../../../../src/shared/personal/agent-slots'
import { tr } from '../../i18n/language'
import type { Desktop } from '../../shell/desktop'
import { record } from '../../shell/records'
export type { Slot }

export function slotsFrom(input: unknown) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.length > 64 ||
    input.some((row) => !AgentSlotSchema.safeParse(row).success)
  ) {
    return []
  }
  const slots = normalizeAgentSlots(input)
  return slots.length === input.length ? slots : []
}

function changed() {
  return new Error(tr('Settings changed. Cancel and try again.'))
}

export function globalRoster(app: Desktop) {
  const slots = computed(() => slotsFrom(app.settings.value('personalAgentSlots')))
  return editor(app, slots, async (before, next) => {
    const result = await app.client.call('settings.get')
    if (
      !record(result) ||
      !record(result.settings) ||
      JSON.stringify(slotsFrom(result.settings.personalAgentSlots)) !== JSON.stringify(before)
    ) {
      throw changed()
    }
    await app.settings.save({ personalAgentSlots: next })
  })
}

export function editor(
  app: Desktop,
  slots: () => Slot[],
  write: (before: Slot[], after: Slot[]) => Promise<void>
) {
  const saving = signal(false)
  const leader = computed(() => slots().find((row) => row.role === 'leader'))
  const workers = computed(() => slots().filter((row) => row.role === 'worker'))
  async function commit(next: Slot[], expected?: Slot) {
    const before = slots()
    if (!before.length || saving() || before.length > 64 || next.length > 64) {
      throw new Error(tr('The team cannot be saved.'))
    }
    if (
      expected &&
      JSON.stringify(before.find((row) => row.id === expected.id)) !== JSON.stringify(expected)
    ) {
      throw changed()
    }
    saving.set(true)
    try {
      await write(before, next)
    } finally {
      saving.set(false)
    }
  }
  async function save(row: Slot, previous?: Slot) {
    if (!previous && slots().some((item) => item.id === row.id)) {
      throw changed()
    }
    await commit(upsertAgentSlot(slots(), row), previous)
  }
  function remove(row: Slot) {
    if (row.role === 'leader') {
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Remove worker?'),
      description: row.name,
      action: tr('Remove'),
      run: () => commit(removeAgentSlot(slots(), row.id), row)
    })
  }
  function promote(row: Slot) {
    const before = JSON.stringify(slots())
    app.open({
      kind: 'confirm',
      title: tr('Set as Leader'),
      description: tr('The current Leader will become a frontline worker.'),
      action: tr('Set as Leader'),
      danger: false,
      async run() {
        if (before !== JSON.stringify(slots())) {
          throw changed()
        }
        await commit(setLeaderSlot(slots(), row.id), row)
      }
    })
  }
  return { leader, workers, save, saving, remove, promote, slots }
}
export type Roster = ReturnType<typeof editor>
