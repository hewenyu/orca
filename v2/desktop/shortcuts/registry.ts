import { tr } from '../i18n/language'
import { cleanup, computed, keymap, platform, signal } from 'nsh'
import { z } from 'zod'
import {
  KEYBINDING_DEFINITIONS,
  getKeybindingDefinition
} from '../../../src/shared/keybindings/definitions'
import { getEffectiveKeybindingsForAction } from '../../../src/shared/keybindings/effective'
import { findKeybindingConflictsForDefinitions } from '../../../src/shared/keybindings/formatting'
import { normalizeKeybindingListForAction } from '../../../src/shared/keybindings/normalization'
import type { KeybindingActionId, KeybindingOverrides } from '../../../src/shared/keybindings/types'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import type { RuntimeRpcClient } from '../runtime'
import type { hostSettings } from '../settings/host'
import { errorText } from '../shell/catalog'

export type ActionId = KeybindingActionId
const hostBindings = z.record(z.string(), z.array(z.string()))
const schema = z.object({
  platform: z.enum(['darwin', 'linux', 'win32']),
  path: z.string(),
  exists: z.boolean(),
  overrides: hostBindings,
  commonOverrides: hostBindings,
  generation: z.number().optional(),
  floatingWorkspaceShortcutsActive: z.boolean().optional(),
  diagnostics: z.array(z.object({ message: z.string(), actionId: z.string().optional() }))
})
const aliases: Record<string, string> = {
  ArrowRight: 'right',
  ArrowLeft: 'left',
  ArrowDown: 'down',
  ArrowUp: 'up',
  BracketRight: ']',
  BracketLeft: '[',
  Equal: '=',
  Plus: 'plus',
  Underscore: '-',
  Period: '.',
  Comma: ',',
  Slash: '/',
  Backslash: '\\',
  Quote: "'",
  Backquote: '`',
  Semicolon: ';',
  NumpadAdd: 'plus',
  NumpadSubtract: 'minus'
}
// GTK keymap uses the US key without shift. Chords are stored in the host's portable notation.
export function keystroke(chord: string) {
  const parts = chord.split('+')
  const last = parts.pop()
  return [...parts, last && (aliases[last] ?? last)].join('+').toLowerCase()
}
const unavailable = new Set([
  'workspace.openBoard',
  'dashboard.toggle',
  'view.plugins',
  'view.tasks',
  'voice.dictation',
  'terminal.switchInputSource',
  'tab.newBrowser',
  'tab.newBrowserSplitRight',
  'tab.newSimulator'
])
function supported(id: ActionId, floating: boolean, disabled: unknown) {
  if (unavailable.has(id) || id.startsWith('browser.') || id.startsWith('botItem.')) {
    return false
  }
  if (id.startsWith('floating')) {
    return floating
  }
  if (id.startsWith('tab.newAgent.')) {
    const name = id.slice('tab.newAgent.'.length)
    return (
      isSupportedPersonalTuiAgent(name) && !(Array.isArray(disabled) && disabled.includes(name))
    )
  }
  return true
}
const empty: KeybindingOverrides = {}
export function shortcuts(client: RuntimeRpcClient, settings: ReturnType<typeof hostSettings>) {
  const snapshot = signal<z.infer<typeof schema>>()
  const saving = signal<ActionId>()
  const error = signal('')
  const recording = signal<ActionId>()
  const os = computed(
    () =>
      snapshot()?.platform ??
      (platform.os === 'macos' ? 'darwin' : platform.os === 'windows' ? 'win32' : 'linux')
  )
  const overrides = computed<KeybindingOverrides>(() => snapshot()?.overrides ?? empty)
  const definitions = computed(() =>
    KEYBINDING_DEFINITIONS.filter((d) =>
      supported(
        d.id,
        snapshot()?.floatingWorkspaceShortcutsActive === true,
        settings.value('disabledTuiAgents')
      )
    )
  )
  function receive(data: unknown) {
    const result = schema.safeParse(data)
    if (!result.success) {
      error.set(tr('Invalid keyboard shortcut data.'))
      return
    }
    if ((result.data.generation ?? 0) < (snapshot()?.generation ?? 0)) {
      return
    }
    snapshot.set(result.data)
    error.set('')
  }
  const stop = client.subscribe('keybindings.subscribe', {}, receive, (e) =>
    error.set(errorText(e))
  )
  cleanup(() => {
    void stop().catch(() => {})
  })
  const conflicts = computed(() =>
    findKeybindingConflictsForDefinitions(definitions(), os(), overrides())
  )
  function bindings(id: ActionId) {
    return getEffectiveKeybindingsForAction(id, os(), overrides())
  }
  function keys(id: ActionId) {
    return [...new Set(bindings(id).map(keystroke))]
  }
  const controls = new Map<string, Set<() => void>>()
  const claimed = computed(
    () =>
      new Set(
        definitions()
          .flatMap((d) => keys(d.id))
          .map((key) => key.replace(/^mod\+/, os() === 'darwin' ? 'cmd+' : 'ctrl+'))
      )
  )
  function modified(id: ActionId) {
    const common = snapshot()?.commonOverrides[id]
    return (
      Object.hasOwn(overrides(), id) &&
      (common !== undefined ||
        JSON.stringify(bindings(id)) !==
          JSON.stringify(getEffectiveKeybindingsForAction(id, os(), empty)))
    )
  }
  async function change(id: ActionId, text: string | null) {
    if (saving()) {
      throw new Error(tr('Wait for the previous shortcut update.'))
    }
    const bindings = text === null ? null : normalizeKeybindingListForAction(id, text)
    if (bindings !== null) {
      if (!Array.isArray(bindings)) {
        throw new Error(bindings.ok ? tr('Invalid keyboard shortcut.') : bindings.error)
      }
      for (const binding of bindings) {
        keymap.label(keystroke(binding))
      }
      const next = { ...overrides(), [id]: bindings }
      const conflict = findKeybindingConflictsForDefinitions(definitions(), os(), next, {
        relevantActionIds: [id]
      }).find((c) => c.actionIds.includes(id))
      if (conflict) {
        const titles = conflict.actionIds
          .filter((action) => action !== id)
          .map((action) => getKeybindingDefinition(action)?.title ?? action)
        throw new Error(
          tr('{{key}} is already assigned to {{titles}}.', {
            key: conflict.binding,
            titles: titles.join(', ')
          })
        )
      }
    }
    saving.set(id)
    try {
      receive(await client.call('keybindings.setAction', { actionId: id, bindings }))
    } finally {
      saving.set(undefined)
    }
  }
  async function reload() {
    receive(await client.call('keybindings.reload', {}))
  }
  return {
    snapshot,
    error,
    os,
    keys,
    bindings,
    overrides,
    modified,
    definitions,
    saving,
    recording,
    controls,
    claimed,
    conflicts,
    change,
    reload
  }
}
