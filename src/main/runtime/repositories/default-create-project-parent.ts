import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  getDefaultProjectsDir,
  getDefaultWorkspaceDir,
  getLegacyDefaultProjectsDir,
  getLegacyDefaultWorkspaceDir
} from '../../../shared/orca-profiles/constants'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { getEffectiveHostSetting } from '../../../shared/execution-host/host-setting-overrides'

/** Where Create project suggests new projects on this host. Ignores the seeded workspaceDir (treating it as user intent nests projects inside the worktree root) and repo-relative ones like .orca/worktrees, which name no folder until there is a repo. */
export function getDefaultCreateProjectParent(
  settings: Pick<GlobalSettings, 'hostSettingOverrides'> & { workspaceDir?: string }
): string {
  const home = homedir()
  const configured = getEffectiveHostSetting(
    settings,
    LOCAL_EXECUTION_HOST_ID,
    'defaultWorktreeLocation',
    settings.workspaceDir ?? ''
  ).trim()
  const normalizedConfigured = normalizeRuntimePathForComparison(configured)
  const isUntouchedDefault =
    normalizedConfigured === normalizeRuntimePathForComparison(getDefaultWorkspaceDir(home)) ||
    normalizedConfigured === normalizeRuntimePathForComparison(getLegacyDefaultWorkspaceDir(home))
  if (configured && isAbsolute(configured) && !isUntouchedDefault) {
    return configured
  }
  return defaultProjectsDirectory(home)
}

function isExistingDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export function defaultProjectsDirectory(home: string): string {
  const preferred = getDefaultProjectsDir(home)
  if (isExistingDirectory(preferred)) {
    return preferred
  }
  const legacy = getLegacyDefaultProjectsDir(home)
  return isExistingDirectory(legacy) ? legacy : preferred
}
