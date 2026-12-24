import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'

export const WORKTREE_SET_COMMAND_SPEC: CommandSpec = {
  path: ['worktree', 'set'],
  summary: 'Update Sunshine metadata for a worktree',
  usage: PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
    ? 'orca worktree set --worktree <selector> [--display-name <name>] [--issue <number|null>] [--pr <number|null>] [--linear-issue <identifier-or-url|null>] [--gitlab-issue <number-or-url|null>] [--gitlab-mr <number-or-url|null>] [--comment <text>] [--workspace-status <id>] [--unread|--read] [--parent-worktree <selector>|--no-parent] [--json]'
    : 'orca worktree set --worktree <selector> [--display-name <name>] [--issue <number|null>] [--pr <number|null>] [--comment <text>] [--workspace-status <id>] [--unread|--read] [--parent-worktree <selector>|--no-parent] [--json]',
  allowedFlags: [
    ...GLOBAL_FLAGS,
    'worktree',
    'display-name',
    'issue',
    'pr',
    'linear-issue',
    'gitlab-issue',
    'gitlab-mr',
    'comment',
    'workspace-status',
    'unread',
    'read',
    'parent-worktree',
    'parent-environment',
    'no-parent'
  ],
  booleanFlags: ['no-parent', 'read'],
  notes: [
    'Workspace status ids match the board columns (defaults: todo, in-progress, in-review, completed); custom statuses use their configured id.',
    'Pass --comment "" (or --comment=) to clear the comment.',
    'Pass --display-name "" (or --display-name=) to return a worktree\'s name to automatic, following its branch.',
    ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? ['Pass --linear-issue null to clear the Linear issue link.']
      : []),
    '--parent-worktree is looked up in this local Sunshine runtime.',
    PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? 'Pass --pr null, --gitlab-issue null, or --gitlab-mr null to clear only the matching link.'
      : 'Pass --issue null or --pr null to clear only the matching link.',
    PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? 'Each link flag updates its own field and leaves unrelated links unchanged. GitLab URLs must match the stored source project or remote; they cannot select a foreign project.'
      : 'Each link flag updates its own field and leaves unrelated links unchanged.',
    'On a folder workspace (folder:<id>, or a path:/name: selector that matches one), only --display-name, --comment, --workspace-status and --unread/--read apply. Parent and link flags are refused; link it with orca reference add. A folder workspace has no automatic name, so a blank --display-name is refused.'
  ],
  examples: [
    ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? [
          'orca worktree set --worktree active --linear-issue STA-335 --json',
          'orca worktree set --worktree active --linear-issue null --json'
        ]
      : []),
    'orca worktree set --worktree active --comment "" --json',
    'orca worktree set --worktree active --workspace-status in-review --unread --json'
  ]
}
