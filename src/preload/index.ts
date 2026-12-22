import { contextBridge, ipcRenderer } from 'electron'
import { HIDDEN_WINDOW_FRAME_PUMP_STOP_CHANNEL } from '../shared/app-lifecycle/windows/hidden-window-frame-pump'
import { installHiddenWindowFramePump } from './renderer/hidden-window-frame-pump'
import type { PreloadApi } from './api-types'
import './renderer/renderer-runtime'
import { installHistorySwipeWheel } from './history-swipe/history-swipe-wheel'
import { directorApi } from './api/director-bridge'
import { appApi } from './api/app-bridge'
import { platformApi } from './api/platform-bridge'
import { wslApi } from './api/wsl/wsl-bridge'
import { wslMoveApi } from './api/wsl/wsl-move-bridge'
import { wslDriveProjectApi } from './api/wsl/wsl-drive-project-bridge'
import { wslDriveUncConversionApi } from './api/wsl/wsl-drive-unc-conversion-bridge'
import { pwshApi } from './api/terminal/pwsh-bridge'
import { gitBashApi } from './api/terminal/git-bash-bridge'
import { pluginsApi } from './api/plugins/plugins-bridge'
import { reposApi } from './api/projects/repos-bridge'
import { projectsApi } from './api/projects/projects-bridge'
import { projectGroupsApi } from './api/projects/project-groups-bridge'
import { folderWorkspacesApi } from './api/workspaces/folder-workspaces-bridge'
import { sparsePresetsApi } from './api/source-control/sparse-presets-bridge'
import { worktreesApi } from './api/workspaces/worktrees-bridge'
import { workspaceCleanupApi } from './api/workspaces/workspace-cleanup-bridge'
import { workspaceSpaceApi } from './api/workspaces/workspace-space-bridge'
import { workspacePortsApi } from './api/workspaces/workspace-ports-bridge'
import { linkPreviewApi } from './api/link-preview/link-preview-bridge'
import { ptyApi } from './api/terminal/pty-bridge'
import { crashReportsApi } from './api/diagnostics/crash-reports-bridge'
import { exportApi } from './api/document-preview/export-bridge'
import { ghApi } from './api/github/gh-bridge'
import { hostedReviewApi } from './api/hosted-review/hosted-review-bridge'
import { glApi } from './api/gitlab/gitlab'
import { diagnosticsApi } from './api/diagnostics/diagnostics-bridge'
import { settingsApi } from './api/preferences/settings-bridge'
import { agentAwakeApi } from './api/agent-status/agent-awake-bridge'
import { localhostWorktreeLabelsApi } from './api/workspaces/localhost-worktree-labels-bridge'
import { keybindingsApi } from './api/preferences/keybindings-bridge'
import { cliApi } from './api/cli-install/cli-bridge'
import { preflightApi } from './api/preflight/preflight-bridge'
import { backgroundWorkerApi } from './api/diagnostics/background-worker-bridge'
import { notificationsApi } from './api/notifications/notifications-bridge'
import { onboardingApi } from './api/onboarding/onboarding-bridge'
import { dashboardApi } from './api/window-ui/dashboard-bridge'
import { terminalPreviewApi } from './api/terminal/terminal-preview-bridge'
import { macosTccPromptsApi } from './api/desktop-permissions/macos-tcc-prompts-bridge'
import { developerPermissionsApi } from './api/desktop-permissions/developer-permissions-bridge'
import { computerUsePermissionsApi } from './api/desktop-permissions/computer-use-permissions-bridge'
import { shellApi } from './api/terminal/shell-bridge'
import { botChangesApi } from './api/bot-changes-bridge'
import { skillsApi } from './api/skills/skills-bridge'
import { petApi } from './api/pets/pet-bridge'
import { appIconApi } from './api/window-ui/app-icon-bridge'
import { emulatorApi } from './api/emulator/emulator-bridge'
import { hooksApi } from './api/agent-hooks/hooks-bridge'
import { ephemeralVmApi } from './api/cloud-workspaces/ephemeral-vm-bridge'
import { cacheApi } from './api/github/cache-bridge'
import { sessionApi } from './api/workspaces/session-bridge'
import { docPreviewApi } from './api/document-preview/doc-preview-bridge'
import { notebookApi } from './api/document-preview/notebook-bridge'
import { fsApi } from './api/filesystem/fs-bridge'
import { gitApi } from './api/source-control/git-bridge'
import { uiApi } from './api/window-ui/ui-bridge'
import { ownershipApi } from './api/window-ui/ownership-bridge'
import { statsApi } from './api/diagnostics/stats-bridge'
import { memoryApi } from './api/diagnostics/memory-bridge'
import { aiVaultApi } from './api/ai-vault/ai-vault-bridge'
import { nativeChatApi } from './api/native-chat/native-chat-bridge'
import { runtimeApi } from './api/runtime/runtime-bridge'
import { runtimeEnvironmentsApi } from './api/runtime/runtime-environments-bridge'
import { sshApi } from './api/ssh/ssh-bridge'
import { plainSshTerminalApi } from './api/terminal/plain-ssh-terminal-bridge'
import { automationsApi } from './api/automations/automations-bridge'
import { e2eApi } from './api/diagnostics/e2e-bridge'
import { agentStatusApi } from './api/agent-status/agent-status-bridge'
import { speechApi } from './api/speech/speech-bridge'

const api = {
  director: directorApi,
  app: appApi,
  platform: platformApi,
  wsl: wslApi,
  wslMove: wslMoveApi,
  wslDriveProject: wslDriveProjectApi,
  wslDriveUnc: wslDriveUncConversionApi,
  pwsh: pwshApi,
  gitBash: gitBashApi,
  plugins: pluginsApi,
  repos: reposApi,
  projects: projectsApi,
  projectGroups: projectGroupsApi,
  folderWorkspaces: folderWorkspacesApi,
  sparsePresets: sparsePresetsApi,
  worktrees: worktreesApi,
  workspaceCleanup: workspaceCleanupApi,
  workspaceSpace: workspaceSpaceApi,
  workspacePorts: workspacePortsApi,
  linkPreview: linkPreviewApi,
  pty: ptyApi,
  crashReports: crashReportsApi,
  export: exportApi,
  gh: ghApi,
  hostedReview: hostedReviewApi,
  gl: glApi,
  diagnostics: diagnosticsApi,
  settings: settingsApi,
  agentAwake: agentAwakeApi,
  localhostWorktreeLabels: localhostWorktreeLabelsApi,
  keybindings: keybindingsApi,
  cli: cliApi,
  preflight: preflightApi,
  backgroundWorker: backgroundWorkerApi,
  notifications: notificationsApi,
  onboarding: onboardingApi,
  dashboard: dashboardApi,
  terminalPreview: terminalPreviewApi,
  macosTccPrompts: macosTccPromptsApi,
  developerPermissions: developerPermissionsApi,
  computerUsePermissions: computerUsePermissionsApi,
  shell: shellApi,
  botChanges: botChangesApi,
  skills: skillsApi,
  pet: petApi,
  appIcon: appIconApi,
  emulator: emulatorApi,
  hooks: hooksApi,
  ephemeralVm: ephemeralVmApi,
  cache: cacheApi,
  session: sessionApi,
  docPreview: docPreviewApi,
  notebook: notebookApi,
  fs: fsApi,
  git: gitApi,
  ui: uiApi,
  ownership: ownershipApi,
  stats: statsApi,
  memory: memoryApi,
  aiVault: aiVaultApi,
  nativeChat: nativeChatApi,
  runtime: runtimeApi,
  runtimeEnvironments: runtimeEnvironmentsApi,
  ssh: sshApi,
  plainSsh: plainSshTerminalApi,
  automations: automationsApi,
  e2e: e2eApi,
  agentStatus: agentStatusApi,
  speech: speechApi
} satisfies PreloadApi

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  window.api = api
}

installHiddenWindowFramePump(
  process.argv,
  (stop) => ipcRenderer.once(HIDDEN_WINDOW_FRAME_PUMP_STOP_CHANNEL, stop),
  {
    rootStyle: () => document.documentElement?.style ?? null,
    requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
    every: (callback, ms) => {
      const handle = window.setInterval(callback, ms)
      return () => window.clearInterval(handle)
    }
  }
)

if (process.platform === 'darwin') {
  installHistorySwipeWheel({
    send: (channel, wheel) => ipcRenderer.send(channel, wheel),
    on: (channel, listener) => ipcRenderer.on(channel, (_event, payload) => listener(payload))
  })
}
