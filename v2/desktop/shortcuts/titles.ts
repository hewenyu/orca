import type { KeybindingDefinition } from '../../../src/shared/keybindings/types'
import { tr } from '../i18n/language'

// Preserve the settings captions and keep the original registry names as search terms.
const titles: Record<string, string> = {
  'worktree.quickOpen': 'Go to file',
  'app.settings': 'Open settings',
  'app.forceReload': 'Force reload',
  'workspace.delete': 'Delete workspace',
  'workspace.openBoard': 'Toggle workspace board',
  'dashboard.toggle': 'Toggle agent dashboard',
  'workspace.selectByIndex': 'Select workspace 1–9',
  'sidebar.left.toggle': 'Toggle sidebar',
  'sidebar.right.toggle': 'Toggle right sidebar',
  'sidebar.search.toggle': 'Show search',
  'sidebar.sourceControl.toggle': 'Show source control',
  'sidebar.checks.toggle': 'Show checks',
  'sidebar.ports.toggle': 'Show ports',
  'sidebar.sleepingWorkspaces.toggle': 'Toggle sleeping workspaces',
  'floatingTerminal.toggle': 'Toggle floating terminal',
  'floatingWorkspace.maximize': 'Maximize floating workspace panel',
  'floatingWorkspace.minimize': 'Minimize floating workspace panel',
  'zoom.in': 'Zoom in',
  'zoom.out': 'Zoom out',
  'zoom.reset': 'Reset size',
  'worktree.history.back': 'Worktree history back',
  'worktree.history.forward': 'Worktree history forward',
  'tab.selectByIndex': 'Select tab 1–9',
  'editor.save': 'Save file',
  'editor.markdownPreview': 'Show Markdown preview',
  'editor.toggleWordWrap': 'Toggle word wrap',
  'editor.toggleChangesView': 'Toggle changes view',
  'editor.copyContext': 'Copy context',
  'editor.previousChange': 'Go to previous change',
  'editor.nextChange': 'Go to next change',
  'editor.addReviewNote': 'Add review note',
  'sourceControl.sendReviewNotes': 'Send review notes to agent',
  'settings.search': 'Search settings',
  'terminal.setTitle': 'Set title…',
  'sidebar.projects.toggleCollapse': 'Collapse / expand all projects',
  'sidebar.childWorkspaces.toggle': 'Toggle child workspaces',
  'terminal.clearPaneTitle': 'Clear pane title',
  'editor.navigateBack': 'Navigate back',
  'editor.navigateForward': 'Navigate forward',
  'editor.goToSymbolInWorkspace': 'Go to symbol in workspace'
}
export function title(item: KeybindingDefinition) {
  if (item.id.startsWith('tab.newAgent.')) {
    return tr('New {{agent}} tab', { agent: item.title.slice(4, -4) })
  }
  return tr(titles[item.id] ?? item.title)
}
export function category(group: string) {
  switch (group) {
    case 'Quick Commands':
      return tr('Quick commands')
    case 'Terminal Panes':
      return tr('Terminal panes')
    case 'Tab Navigation':
      return tr('Tab navigation')
    default:
      return tr(group)
  }
}
