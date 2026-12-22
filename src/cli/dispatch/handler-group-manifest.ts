import type { CommandHandler } from './dispatch'
import { AGENT_HANDLER_GROUPS } from '../agents/agent-handler-groups'
import { REFERENCE_HANDLER_GROUP } from '../references/reference-handler-group'
import { PLUGIN_HANDLER_GROUPS } from '../plugins/plugin-handler-groups'
import { WORKTREE_HANDLER_GROUPS } from '../workspaces/worktree-handler-groups'

export type HandlerGroup = {
  name: string
  // Eager keys allow routing and duplicate checks without importing each handler graph.
  keys: readonly string[]
  load: () => Promise<Record<string, CommandHandler>>
}

export const HANDLER_GROUPS: readonly HandlerGroup[] = [
  REFERENCE_HANDLER_GROUP,
  {
    name: 'core',
    keys: ['open', 'status'],
    load: async () => (await import('../runtime/commands/cli-lifecycle-handlers.js')).CORE_HANDLERS
  },
  {
    name: 'automations',
    keys: [
      'automations list',
      'automations show',
      'automations create',
      'automations edit',
      'automations remove',
      'automations run',
      'automations runs',
      'automations cancel-run'
    ],
    load: async () => (await import('../automations/automations.js')).AUTOMATION_HANDLERS
  },
  {
    name: 'project',
    keys: [
      'project list',
      'project setups',
      'project setup-existing-folder',
      'project setup-clone',
      'project setup-create',
      'project setup-update',
      'project setup-delete'
    ],
    load: async () => (await import('../projects/project.js')).PROJECT_HANDLERS
  },
  {
    name: 'repo',
    keys: [
      'repo list',
      'repo add',
      'repo show',
      'repo set',
      'repo hide',
      'repo unhide',
      'repo set-base-ref',
      'repo search-refs'
    ],
    load: async () => (await import('../projects/repo.js')).REPO_HANDLERS
  },
  ...WORKTREE_HANDLER_GROUPS,
  {
    name: 'file',
    keys: ['file open', 'file diff', 'file open-changed'],
    load: async () => (await import('../files/file.js')).FILE_HANDLERS
  },
  {
    name: 'terminal',
    keys: [
      'terminal list',
      'terminal show',
      'terminal read',
      'terminal send',
      'terminal wait',
      'terminal rename',
      'terminal set-pane-title',
      'terminal create',
      'terminal switch',
      'terminal close',
      'terminal split'
    ],
    load: async () => (await import('../terminals/terminal.js')).TERMINAL_HANDLERS
  },
  {
    name: 'emulator',
    keys: [
      'emulator list',
      'emulator devices',
      'emulator attach',
      'emulator tap',
      'emulator type',
      'emulator gesture',
      'emulator button',
      'emulator rotate',
      'emulator exec',
      'emulator kill',
      'emulator shutdown',
      'emulator install',
      'emulator launch',
      'emulator permissions',
      'emulator ax',
      'emulator logcat'
    ],
    load: async () => (await import('../emulator/emulator.js')).EMULATOR_HANDLERS
  },
  {
    name: 'computer',
    keys: [
      'computer capabilities',
      'computer list-apps',
      'computer permissions',
      'computer launch-app',
      'computer list-windows',
      'computer get-app-state',
      'computer wait',
      'computer click',
      'computer perform-secondary-action',
      'computer scroll',
      'computer drag',
      'computer type-text',
      'computer press-key',
      'computer hotkey',
      'computer paste-text',
      'computer set-value'
    ],
    load: async () => (await import('../computer/computer.js')).COMPUTER_HANDLERS
  },
  ...AGENT_HANDLER_GROUPS,
  {
    name: 'profile-state',
    keys: ['profile state exports', 'profile state rollback'],
    load: async () => (await import('../profiles/profile-state.js')).PROFILE_STATE_HANDLERS
  },
  {
    name: 'diagnostics',
    keys: ['diagnostics memory', 'terminal-daemon status', 'terminal-daemon restart'],
    load: async () => (await import('../diagnostics/diagnostics.js')).DIAGNOSTICS_HANDLERS
  },
  {
    name: 'introspection',
    keys: ['agent-context'],
    load: async () =>
      (await import('../discovery/agent-context-handlers.js')).INTROSPECTION_HANDLERS
  },
  {
    name: 'installed-skills',
    keys: ['skills installed'],
    load: async () => (await import('../skills/installed-skills.js')).INSTALLED_SKILL_HANDLERS
  },
  ...PLUGIN_HANDLER_GROUPS,
  {
    name: 'skills',
    keys: ['skills list', 'skills get', 'skills install', 'skills update'],
    load: async () => (await import('../skills/skills.js')).SKILL_HANDLERS
  },
  {
    name: 'search',
    keys: ['search'],
    load: async () => (await import('../session-search/search.js')).SEARCH_HANDLERS
  },
  {
    name: 'ports',
    keys: ['ports'],
    load: async () => (await import('../workspace-ports/ports.js')).PORTS_HANDLERS
  },
  {
    name: 'window',
    keys: ['window list', 'window focus'],
    load: async () => (await import('../windows/window-commands.js')).WINDOW_HANDLERS
  },
  {
    name: 'tab-window',
    keys: ['tab move'],
    load: async () =>
      (await import('../windows/tab-window-move-command.js')).TAB_WINDOW_MOVE_HANDLERS
  }
]
