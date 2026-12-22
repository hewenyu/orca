import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { dirname, join } from 'node:path'

// Capture after dev redirection but before app.setName changes path casing and loses case-sensitive data.
let _dataFile: string | null = null
let _userDataDir: string | null = null

export function initDataPath(): void {
  const userDataDir = getAppEnvironment().getPath('userData')
  _userDataDir = userDataDir
  _dataFile = join(userDataDir, 'orca-data.json')
}

export function getDataFile(): string {
  if (!_dataFile) {
    const userDataDir = getAppEnvironment().getPath('userData')
    _userDataDir = userDataDir
    _dataFile = join(userDataDir, 'orca-data.json')
  }
  return _dataFile
}

// Cache polls use a disposable sidecar to avoid full-profile rewrites; snapshots accelerate next-launch badges.
export function getGithubCacheFile(dataFile = getDataFile()): string {
  return join(dirname(dataFile), 'orca-github-cache.json')
}

/** Reuse the path captured before app.setName; late resolution can change the case-sensitive path. */
export function getCanonicalUserDataPath(): string {
  if (!_userDataDir) {
    _userDataDir = getAppEnvironment().getPath('userData')
  }
  return _userDataDir
}
