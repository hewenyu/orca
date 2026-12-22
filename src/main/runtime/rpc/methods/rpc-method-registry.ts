import { EAGER_CORE_RPC_METHODS, EAGER_SERVICE_RPC_METHODS } from './eager-rpc-method-registry'
import { DESKTOP_WINDOW_METHODS } from './host-management/desktop-window'
import { AGENT_HOOK_METHODS } from './agent-hooks/agent-hooks'
import { HOST_CAPABILITY_METHODS } from './host-management/host-capabilities'
import { RUNTIME_CLIENT_CAPABILITY_METHODS } from './client-events/runtime-client-capabilities'
import { SIDEBAR_REPO_ICON_METHODS } from './sidebar-inputs/sidebar-repo-icons'
import { REPO_METHODS } from './projects/repo'
import { WORKTREE_METHODS } from './workspaces/worktree'
import { SESSION_TAB_METHODS } from './session-tabs/session-tabs'
import { SPEECH_METHODS } from './speech/speech'
import { EMULATOR_METHODS } from './emulator/emulator'
import { GITLAB_METHODS } from './source-control/gitlab/gitlab'
import { HOSTED_REVIEW_METHODS } from './source-control/reviews/hosted-review'
import { COMPUTER_METHODS } from './computer/computer'
import { AUTOMATION_METHODS } from './automations/automations'
import { AUTOMATIC_WORK_METHODS } from './automations/automatic-work'
import { SKILL_METHODS } from './skills/skills'
import { LINK_PREVIEW_METHODS } from './link-preview/link-preview'
import { DIAGNOSTICS_METHODS } from './host-management/diagnostics'
import { AI_VAULT_METHODS } from './history/ai-vault'
import { MANAGED_RUNTIME_INSTALL_METHODS } from './host-management/managed-runtime-install'
import { PLUGIN_LIST_METHODS } from './plugins/plugin-list-rpc'
import { PLUGIN_METHODS } from './plugins/plugins'
import { PLUGIN_VIEW_METHODS } from './plugins/plugin-view'
import { PLUGIN_DEV_EMIT_METHODS } from './plugins/plugin-dev-emit'
import { PLUGIN_DEV_REQUEST_METHODS } from './plugins/plugin-dev-request'
import { PLUGIN_INSTALL_METHODS } from './plugins/plugin-install-methods'
import { PREFLIGHT_METHODS } from './preflight/preflight'
import { WORKSPACE_PORT_METHODS } from './workspace-ports/workspace-ports'
import { ENVIRONMENT_DOCTOR_METHODS } from './host-management/environment-doctor'
import { REFERENCE_METHODS } from './reference/reference'
import { STATS_METHODS } from './host-management/stats'
import { GITHUB_METHODS } from './source-control/github/github'
import { WORKSPACE_CLEANUP_RUNNER_METHODS } from './workspaces/workspace-cleanup-runner-methods'
import { WORKSPACE_CLEANUP_SCAN_METHODS } from './workspaces/workspace-cleanup-scan-method'
import { WORKSPACE_SPACE_METHODS } from './workspaces/workspace-space-methods'
import { WORKTREE_ARCHIVE_METHODS } from './workspaces/worktree-archive-methods'
import { AGENT_CONVERSATION_METHODS } from './agent-conversations/agent-conversation-methods'
import { NOTIFICATION_METHODS } from './notifications/notifications'
import { SESSION_TAB_OPEN_FILE_METHOD } from './session-tabs/session-tab-open-file-method'
import { FILE_METHODS } from './files/files'
import { GIT_METHODS } from './source-control/git/git'
import { CLIPBOARD_METHODS } from './clipboard/clipboard'
import { SESSION_TERMINAL_SCROLLBACK_METHODS } from './terminal/session-terminal-scrollback'
import { WORKTREE_AUTO_NAME_METHODS } from './workspaces/worktree-auto-name-methods'
import { TERMINAL_ORPHAN_METHODS } from './terminal/terminal-orphan'
import { TERMINAL_METHODS } from './terminal/terminal'
import { AGENT_SESSION_METHODS } from './terminal/agent-session'
import { STRUCTURED_AGENT_SESSION_ATTACHMENT_METHODS } from './structured-sessions/attachments/structured-agent-session-attachments'
import { STRUCTURED_AGENT_SESSION_VISUAL_METHODS } from './structured-sessions/attachments/structured-agent-session-visual'
import { STRUCTURED_AGENT_SESSION_AGENTS_METHODS } from './structured-sessions/catalog/structured-agent-session-agents'
import { STRUCTURED_AGENT_SESSION_METHODS } from './structured-sessions/structured-agent-session'
import { AGENT_ACTIVITY_METHODS } from './workspaces/agent-activity-methods'
import { TERMINAL_DAEMON_METHODS } from './terminal/terminal-daemon'
import { CLIENT_UI_METHODS } from './client-state/client-ui'
import { WINDOW_OWNERSHIP_METHODS } from './window-ownership/window-ownership'
import { AGENT_LAUNCH_METHODS } from './agent-launch/agent-launch'
import { NATIVE_CHAT_METHODS } from './native-chat/native-chat'

const CORE_RPC_METHODS = [
  ...EAGER_CORE_RPC_METHODS,
  ...DESKTOP_WINDOW_METHODS,
  ...AGENT_HOOK_METHODS,
  ...REPO_METHODS,
  ...WORKTREE_METHODS,
  ...AUTOMATION_METHODS,
  ...AI_VAULT_METHODS,
  ...MANAGED_RUNTIME_INSTALL_METHODS,
  ...REFERENCE_METHODS,
  ...WORKSPACE_CLEANUP_RUNNER_METHODS,
  ...WORKSPACE_CLEANUP_SCAN_METHODS,
  ...WORKSPACE_SPACE_METHODS,
  ...WORKTREE_ARCHIVE_METHODS,
  ...AGENT_CONVERSATION_METHODS,
  ...SESSION_TERMINAL_SCROLLBACK_METHODS,
  ...WORKTREE_AUTO_NAME_METHODS,
  ...AGENT_SESSION_METHODS,
  ...STRUCTURED_AGENT_SESSION_ATTACHMENT_METHODS,
  ...STRUCTURED_AGENT_SESSION_VISUAL_METHODS,
  ...STRUCTURED_AGENT_SESSION_AGENTS_METHODS,
  ...STRUCTURED_AGENT_SESSION_METHODS,
  ...AGENT_ACTIVITY_METHODS,
  ...AGENT_LAUNCH_METHODS
] as const

const SERVICE_RPC_METHODS = [
  ...EAGER_SERVICE_RPC_METHODS,
  ...HOST_CAPABILITY_METHODS,
  ...RUNTIME_CLIENT_CAPABILITY_METHODS,
  ...SIDEBAR_REPO_ICON_METHODS,
  ...SESSION_TAB_METHODS,
  ...SPEECH_METHODS,
  ...EMULATOR_METHODS,
  ...GITLAB_METHODS,
  ...HOSTED_REVIEW_METHODS,
  ...COMPUTER_METHODS,
  ...AUTOMATIC_WORK_METHODS,
  ...SKILL_METHODS,
  ...LINK_PREVIEW_METHODS,
  ...DIAGNOSTICS_METHODS,
  ...PLUGIN_LIST_METHODS,
  ...PLUGIN_METHODS,
  ...PLUGIN_VIEW_METHODS,
  ...PLUGIN_DEV_EMIT_METHODS,
  ...PLUGIN_DEV_REQUEST_METHODS,
  ...PLUGIN_INSTALL_METHODS,
  ...PREFLIGHT_METHODS,
  ...WORKSPACE_PORT_METHODS,
  ...ENVIRONMENT_DOCTOR_METHODS,
  ...STATS_METHODS,
  SESSION_TAB_OPEN_FILE_METHOD,
  ...GITHUB_METHODS,
  ...NOTIFICATION_METHODS,
  ...FILE_METHODS,
  ...GIT_METHODS,
  ...CLIPBOARD_METHODS,
  ...TERMINAL_ORPHAN_METHODS,
  ...TERMINAL_METHODS,
  ...TERMINAL_DAEMON_METHODS,
  ...CLIENT_UI_METHODS,
  ...WINDOW_OWNERSHIP_METHODS,
  ...NATIVE_CHAT_METHODS
] as const

type ConcatMethods<A extends readonly unknown[], B extends readonly unknown[]> = readonly [
  ...A,
  ...B
]

// Named segments keep declaration serialization bounded without erasing method params.
export const ALL_RPC_METHODS: ConcatMethods<typeof CORE_RPC_METHODS, typeof SERVICE_RPC_METHODS> = [
  ...CORE_RPC_METHODS,
  ...SERVICE_RPC_METHODS
] as const
