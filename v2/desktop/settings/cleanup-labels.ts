import { tr } from '../i18n/language'
import type {
  WorkspaceCleanupBlocker,
  WorkspaceCleanupReason
} from '../../../src/shared/workspace-cleanup/workspace-cleanup'
import type {
  WorkspaceCleanupKeepCause,
  WorkspaceCleanupEvaluation
} from '../../../src/shared/workspace-cleanup/workspace-cleanup-evaluation'
import type { WorkspaceCleanupRunTrigger } from '../../../src/shared/workspace-cleanup/workspace-cleanup-run'

type Status =
  | WorkspaceCleanupBlocker
  | WorkspaceCleanupReason
  | WorkspaceCleanupKeepCause
  | WorkspaceCleanupEvaluation['action']
  | WorkspaceCleanupRunTrigger

const labels: Record<Status, string> = {
  delete: 'Delete',
  keep: 'Keep',
  archive: 'Archive',
  archived: 'Archived',
  'main-worktree': 'Main workspace',
  'folder-repo': 'Folder project',
  pinned: 'Pinned',
  'active-workspace': 'Open right now',
  'running-terminal': 'Running terminal process',
  'terminal-liveness-unknown': 'Terminal liveness unknown',
  'dirty-editor-buffer': 'Unsaved editor buffer',
  'recent-visible-context': 'Recently visited tabs',
  'live-agent': 'Active agent',
  'bot-work-active': 'Bot work still active',
  'bot-workspace-shared': 'Still needed by a bot',
  'bot-storage-unverified': "Couldn't verify bot state",
  'open-pr': 'Pull request still open',
  'ssh-disconnected': 'Remote unavailable',
  'wsl-stopped': 'WSL distro unavailable',
  'git-status-error': 'Git status unavailable',
  'dirty-files': 'Changed files',
  'ignored-files': 'Ignored files',
  'unknown-base': 'Could not verify unpushed commits',
  dismissed: 'Ignored',
  'bot-workspace': 'Bot workspace',
  merged: 'Merged',
  unchanged: 'Unchanged',
  inactive: 'Inactive',
  'automation-run': 'Automation run',
  'orchestration-worker': 'Orchestration worker',
  'no-rule-matched': 'No rule matched',
  'recently-active': 'Used in the last hour',
  'agent-running': 'Agent running',
  'terminal-running': 'Terminal running a process',
  'terminal-unknown': 'Terminal state unknown',
  'unsaved-editor-changes': 'Unsaved editor changes',
  'uncommitted-changes': 'Uncommitted changes',
  'unpushed-commits': 'Unpushed commits',
  'git-unknown': "Couldn't read Git status",
  'archive-unavailable': 'Archive not available',
  'archive-script': 'Has an archive script',
  removing: 'Already being removed',
  'folder-workspace-sibling': 'Another repository in this workspace is still in use',
  waiting: 'Waiting',
  'not-removable': 'Main workspace or folder project',
  'project-off': 'Cleanup off for this project',
  'rules-off': 'No rule on',
  startup: 'On startup',
  hourly: 'Hourly',
  settings: 'After a rule change',
  'run-now': 'Run rules now',
  cli: 'From the CLI'
}

function isStatus(status: string): status is Status {
  return Object.hasOwn(labels, status)
}

export function cleanupLabel(status: string) {
  return isStatus(status) ? tr(labels[status]) : status.replaceAll('-', ' ')
}
