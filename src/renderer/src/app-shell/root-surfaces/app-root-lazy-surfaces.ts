import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { withTerminalWebglPrime } from '@/lib/pane-manager/terminal-rendering/terminal-webgl-chunk-prime'

export const QuickOpen = lazy(() => import('../../components/file-actions/quick-open/QuickOpen'))
export const WorkspaceCleanupDialog = lazy(
  () => import('../../components/workspace-cleanup/WorkspaceCleanupDialog')
)
export const DeleteOldOrcaChatsDialog = lazy(
  () => import('../../components/perf-notices/DeleteOldOrcaChatsDialog')
)
export const StatusBar = lazy(() =>
  import('../../components/status-bar/StatusBar').then((module) => ({ default: module.StatusBar }))
)
export const AddRepoDialog = lazy(
  () => import('../../components/sidebar/project-admission/dialog/AddRepoDialog')
)
export const NonGitFolderDialog = lazy(
  () => import('../../components/sidebar/project-admission/dialog/NonGitFolderDialog')
)
export const AddProjectFromFolderDialog = lazy(
  () => import('../../components/sidebar/project-admission/dialog/AddProjectFromFolderDialog')
)
export const DiagramViewerModal = lazy(
  () => import('../../components/editor/diagrams/DiagramViewerModal')
)
export const ProjectAddedDialog = lazy(
  () => import('../../components/sidebar/project-admission/completion/ProjectAddedDialog')
)
export const NodeDistMirrorDialog = lazy(
  () => import('../../components/ssh-host-recovery/NodeDistMirrorDialog')
)
export const DeleteWorktreeDialog = lazy(
  () => import('../../components/sidebar/workspace-actions/deletion/DeleteWorktreeDialog')
)
export const PreservedBranchBatchReviewModal = lazy(
  () =>
    import('../../components/sidebar/workspace-actions/deletion/PreservedBranchBatchReviewModal')
)
export const DictationController = lazy(() =>
  import('../../components/dictation/DictationController').then((module) => ({
    default: module.DictationController
  }))
)
export const FloatingTerminalPanel = lazy(
  withTerminalWebglPrime(() =>
    import('../../components/floating-terminal/FloatingTerminalPanel').then((module) => ({
      default: module.FloatingTerminalPanel
    }))
  )
)
// Load the pet asset/overlay only when enabled.
export const PetOverlay = lazy(() => import('../../components/pet/PetOverlay'))
