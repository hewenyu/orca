import { signal } from 'nsh'
import type { Glyph } from '../ui/controls'
import { tr } from '../i18n/language'

export const pages = {
  general: {
    label: 'General',
    icon: 'House',
    terms:
      'Updates Tabs Editor Confirmations Command line CLI Advanced Workspace folder Preview tabs Auto save Open in'
  },
  agents: {
    label: 'Agents',
    icon: 'Bot',
    terms: 'Agent commands default Codex Claude Antigravity environment status hooks'
  },
  chat: {
    label: 'Chat',
    icon: 'MessageSquare',
    terms: 'permission mode follow-ups context compaction naming approvals'
  },
  orchestration: {
    label: 'Orchestration',
    icon: 'Network',
    terms:
      'Leader Worker team slots Create mode Dev mode Model Reasoning effort Harness Extra launch args Responsibilities scope'
  },
  mobile: {
    label: 'Mobile',
    icon: 'Smartphone',
    terms: 'Phone pair QR devices connection LAN Fingerprint Network address'
  },
  workspaces: {
    label: 'Workspaces & input',
    icon: 'Folder',
    terms: 'Workspace cleanup Automatic cleanup floating workspace'
  },
  terminal: {
    label: 'Terminal',
    icon: 'SquareTerminal',
    terms: 'Quick commands session scrollback history font'
  },
  git: {
    label: 'Git & review',
    icon: 'GitBranch',
    terms: 'Source control Git branch prefix pull request merge review GitHub'
  },
  appearance: {
    label: 'Appearance',
    icon: 'Palette',
    terms:
      'Theme Language UI zoom Interface font Match terminal Built-in Terminal themes Ghostty Kitty Import Editor theme Light Dark Divider thickness Reduce motion Shadows Advanced Status bar Icons 语言 語言 言語 اللغة 언어 Sprache Idioma Langue Язык Dil'
  },
  notifications: { label: 'Notifications', icon: 'Bell', terms: 'Task complete bell alerts sound' },
  keyboard: {
    label: 'Keyboard shortcuts',
    icon: 'Keyboard',
    terms: 'Commands Shortcuts Keybindings'
  },
  privacy: {
    label: 'Privacy & security',
    icon: 'ShieldCheck',
    terms: 'Agent Session Search index permissions network access'
  },
  experimental: {
    label: 'Experimental',
    icon: 'FlaskConical',
    terms:
      'Pet sleep idle agents hibernation Shared Codex servers Threads view App rail Activity Center Bun AOT runtime'
  }
} as const satisfies Record<string, { label: string; icon: Glyph; terms: string }>
export type Page = keyof typeof pages
export type PageGroup = { label: string; pages: Page[] }
export const groups: PageGroup[] = [
  { label: '', pages: ['general'] },
  { label: 'Agents', pages: ['agents', 'chat', 'orchestration'] },
  { label: 'Connections', pages: ['mobile'] },
  { label: 'Workspace', pages: ['workspaces', 'terminal', 'git'] },
  { label: 'App', pages: ['appearance', 'notifications', 'keyboard', 'privacy', 'experimental'] }
]
export function matches(page: Page, query: string) {
  const { label, terms } = pages[page]
  const entries = [label, tr(label), terms, ...terms.split(' ').map((word) => tr(word))]
  if (page === 'appearance') {
    entries.push(
      tr('Match terminal'),
      tr('Built-in'),
      tr('Light editor theme'),
      tr('Dark editor theme')
    )
  }
  const search = entries.join(' ').toLowerCase()
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => search.includes(term))
}

export type ProjectPage =
  | 'general'
  | 'orchestration'
  | 'members'
  | 'secrets'
  | 'hooks'
  | 'worktrees'
  | 'hosts'
  | 'agents'
  | 'source'
export type Route = { page: Page } | { page: 'project'; id: string; detail?: ProjectPage }
export function settingsNavigation() {
  const current = signal<Route>({ page: 'general' })
  const search = signal('')
  function go(page: Page) {
    current.set({ page })
    search.set('')
  }
  function project(id: string, detail?: ProjectPage) {
    current.set({ page: 'project', id, detail })
    search.set('')
  }
  return { current, search, go, project }
}
