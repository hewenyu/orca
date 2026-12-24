export { blockedWslDistroForPath } from './wsl-unc-access-gate'

export const SH_WSL_ENV_FILE = ''

export type WindowsDriveMount = {
  mountPoint: string
  windowsRoot: string | null
}

export type WslDeleteRejectionReason =
  | 'host-update-required'
  | 'invalid-path'
  | 'no-session-directory'
  | 'non-local-host'
  | 'path-outside-known-roots'
  | 'session-in-use'
  | 'synthetic-path'
  | 'undiscoverable-path'
  | 'unexpected-target-kind'
  | 'unsupported-agent'

export class WslDeleteValidationError extends Error {
  constructor(
    readonly reason: WslDeleteRejectionReason,
    message: string
  ) {
    super(message)
    this.name = 'WslDeleteValidationError'
  }
}

export function withWslStopTripwire<T>(_unlessStopped: () => void, work: () => T): T {
  return work()
}

export function throwIfWslStopTripped(): void {}

export function filterPathsToWslDistros(
  paths: readonly string[],
  _distros: readonly string[]
): string[] {
  return [...paths]
}

export function filterPathsToRunningWslDistrosAsync(
  paths: readonly string[],
  _options?: { requireConfirmed?: boolean }
): Promise<string[]> {
  return Promise.resolve([...paths])
}

export function guestUncPath(..._args: unknown[]): string {
  return typeof _args[0] === 'string' ? _args[0] : ''
}

export function resolveWslGuestPath(
  _distro: string,
  windowsPath: string,
  _options?: unknown
): string {
  return windowsPath
}

export function resolveWslGuestPaths(
  _distro: string,
  windowsPaths: readonly string[],
  _options?: unknown
): Promise<string[]> {
  return Promise.resolve([...windowsPaths])
}

export function wslGuestShellPaths(
  paths: readonly string[],
  ..._rest: unknown[]
): {
  prelude: string
  words: string[]
} {
  return { prelude: '', words: [...paths] }
}

export function wslAutomountRootFor(_distro: string): string {
  return '/mnt'
}

export function settleWslAutomountRoot(_distro: string, _options?: unknown): Promise<string> {
  return Promise.resolve('/mnt')
}

export function knownWslAutomountRoots(): readonly string[] {
  return ['/mnt']
}

export function followWslAutomountRoots(_distros: unknown): void {}

export function onWslAutomountRootsChanged(_listener: () => void): () => void {
  return () => {}
}

export function wslDrivePathUnderRoots(_path: string, _roots?: readonly string[]): string | null {
  return null
}

export function resolvesIntoWslShare(_path: string): boolean {
  return false
}

export function resolvesIntoWslShareAsync(_path: string): Promise<boolean> {
  return Promise.resolve(false)
}

export function describeWslUncAccessDenied(
  _path: string,
  _settings?: unknown
): Promise<string | null> {
  return Promise.resolve(null)
}

export function tryDeleteWslUncPath(
  _targetPath: string,
  _options?: { recursive?: boolean; approvedRoots?: readonly string[] }
): Promise<boolean> {
  return Promise.resolve(false)
}

export function tryDeleteWslUncPaths(
  _items: readonly { path: string; recursive: boolean }[],
  _options?: unknown
): Promise<boolean> {
  return Promise.resolve(false)
}

export function tryLinkInsideWslDistro(_existingPath: string, _newPath: string): Promise<boolean> {
  return Promise.resolve(false)
}

export function parseWindowsDriveMountInfo(_mountInfo: string): WindowsDriveMount[] {
  return []
}

export function rekeyWslDriveUncChats(..._args: unknown[]): boolean {
  return false
}

export function recordWslDriveLegacyGitProjects(..._args: unknown[]): boolean {
  return false
}

export function applyNewWindowsDriveProjectDefault(..._args: unknown[]): {
  now: null
  settled: Promise<void>
} {
  return { now: null, settled: Promise.resolve() }
}

export function withoutWslRuntimeRetiredNotices<T>(notices: T, ..._rest: unknown[]): T {
  return notices
}

export function trackNewDriveProjectPin(_repoId: string, _settled?: Promise<void>): void {}

export function newDriveProjectPinSettled(_repoId: string): Promise<void> {
  return Promise.resolve()
}
