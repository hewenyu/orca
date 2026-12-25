import { signal } from 'nsh'
import { record } from '../shell/records'

export const uiScale = signal(1)
export const reduceEffects = signal(false)
export const uiFamily = signal('')
const switches = {
  showAppName: true,
  reduceVisualEffects: false,
  hideChildren: false,
  hideSleeping: false,
  pet: false,
  threads: false,
  activityCenter: true,
  appShortcuts: true,
  showPorts: true,
  showResources: true,
  showBlame: true,
  showAwake: true,
  formatOnSave: false,
  autoSave: false,
  lineNumbers: true,
  wrap: false,
  indentGuides: true,
  autoClose: true,
  confirmPinned: true,
  confirmRunning: true,
  confirmChat: true,
  confirmWorkspace: true,
  previewTabs: true,
  notifications: true,
  muteFocused: true,
  silent: false,
  showPinnedWorktreesInGroups: false,
  diffShowWhitespace: false,
  splitDiff: false,
  chatLocation: true,
  chatMatchTerminal: false,
  chatTurnDiff: true,
  chatScrollToEnd: true,
  chatContinue: false,
  chatNewMessages: true,
  chatPullRequests: true,
  chatSpelling: true,
  chatMarkdown: true,
  linkPreviews: false,
  expandedThinking: false,
  boldBright: true,
  expandedTools: false
}

export type SwitchKey = keyof typeof switches
const sizes = {
  zoom: [100, 80, 150],
  editorSize: [14, 9, 36],
  tabSize: [2, 1, 8],
  chatSize: [13, 12, 28],
  chatCode: [12, 10, 24],
  chatLine: [15, 12, 22],
  chatContrast: [100, 50, 150],
  terminalSize: [14, 9, 36],
  terminalMinimum: [45, 10, 210],
  dividerWidth: [3, 1, 32],
  terminalLeading: [4, 0, 14],
  scrollback: [5000, 0, 100000],
  updateDelay: [0, 0, 30]
} as const
const surface = ['default', 'chat', 'terminal'] as const
const permissions = ['ask', 'accept-edits', 'auto', 'full-access'] as const
const picks = {
  'surface-claude': surface,
  'surface-codex': surface,
  'surface-antigravity': surface,
  'permission-claude': permissions,
  'permission-codex': permissions,
  'permission-antigravity': permissions,
  appThemeLight: ['builtIn', 'terminal'],
  appThemeDark: ['builtIn', 'terminal'],
  editorThemeLight: ['follow', 'light', 'dark'],
  editorThemeDark: ['follow', 'light', 'dark'],
  externalEditor: ['vscode', 'cursor', 'zed', 'devin-desktop', 'antigravity-ide'],
  chatWidth: ['comfortable', 'wide', 'full'],
  chatFont: [
    'Default',
    'Geist',
    'System',
    'Sans',
    'Serif',
    'Monospace',
    'DejaVu Sans Mono',
    'Liberation Mono',
    'Noto Sans Mono'
  ],
  uiFont: ['Geist', 'System', 'Sans', 'Serif', 'Monospace'],
  terminalContrast: ['auto', 'off', 'custom'],
  terminalFont: ['Monospace', 'DejaVu Sans Mono', 'Liberation Mono', 'Noto Sans Mono'],
  companion: ['cat', 'rabbit', 'custom'],
  updates: ['check', 'off', 'install'],
  tabOrder: ['recent', 'position']
} as const

export function validFont(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 128 &&
    value.trim() !== '' &&
    !/\p{Cc}/u.test(value)
  )
}

function accepts(key: string, list: readonly string[], value: string) {
  return key === 'terminalFont' ? validFont(value) : list.includes(value)
}

export function deviceOptions() {
  const values = signal<Record<string, string | number | boolean>>({})
  function hydrate(raw: unknown) {
    if (!record(raw)) {
      return
    }
    const next: Record<string, string | number | boolean> = {}
    for (const name of Object.keys(switches)) {
      const item = raw[name]
      if (typeof item === 'boolean') {
        next[name] = item
      }
    }
    for (const [name, [, min, max]] of Object.entries(sizes)) {
      const item = raw[name]
      if (typeof item === 'number' && Number.isInteger(item) && item >= min && item <= max) {
        next[name] = item
      }
    }
    for (const [name, list] of Object.entries(picks)) {
      const item = raw[name]
      if (typeof item === 'string' && accepts(name, list, item)) {
        next[name] = item
      }
    }
    values.set(next)
  }
  function flag(key: SwitchKey) {
    const stored = values()[key]
    return typeof stored === 'boolean' ? stored : switches[key]
  }
  function size(key: keyof typeof sizes, fallback?: number) {
    const stored = values()[key]
    return typeof stored === 'number' ? stored : (fallback ?? sizes[key][0])
  }
  function choice(key: keyof typeof picks) {
    const stored = values()[key]
    return typeof stored === 'string' ? stored : picks[key][0]
  }
  function enable(key: SwitchKey, value: boolean) {
    values.update((before) => ({ ...before, [key]: value }))
  }
  function adjust(key: keyof typeof sizes, value: number) {
    if (!Number.isFinite(value)) {
      return
    }
    const [, min, max] = sizes[key]
    values.update((before) => ({
      ...before,
      [key]: Math.max(min, Math.min(max, Math.round(value)))
    }))
  }
  function choose(key: keyof typeof picks, value: string) {
    if (accepts(key, picks[key], value)) {
      values.update((before) => ({ ...before, [key]: value }))
    }
  }
  function resetChatAppearance() {
    const keys = new Set([
      'chatMatchTerminal',
      'chatSize',
      'chatCode',
      'chatLine',
      'chatContrast',
      'chatWidth',
      'chatFont'
    ])
    values.update((before) =>
      Object.fromEntries(Object.entries(before).filter(([key]) => !keys.has(key)))
    )
  }
  return { hydrate, values, flag, size, choice, enable, adjust, choose, picks, resetChatAppearance }
}
