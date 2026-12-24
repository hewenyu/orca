export const UNRESOLVED_WSL_DEFAULT = Symbol('unresolved-wsl-default')

export class WslDistroNotInstalledError extends Error {
  constructor(readonly distro: string) {
    super(`WSL distro "${distro}" is not installed.`)
    this.name = 'WslDistroNotInstalledError'
  }
}

export function getCachedWslAvailability(): boolean {
  return false
}

export function hasCachedWslAvailability(): boolean {
  return true
}

export function isWslAvailableAsync(): Promise<boolean> {
  return Promise.resolve(false)
}

export function getCachedWslDistros(): string[] {
  return []
}

export function hasCachedWslDistros(): boolean {
  return true
}

export function listWslDistrosAsync(): Promise<string[]> {
  return Promise.resolve([])
}

export function listRunningWslDistrosAsync(_options?: unknown): Promise<string[]> {
  return Promise.resolve([])
}

export function getDefaultWslDistro(): string | null {
  return null
}

export function resolveWslDefaultDistro(): Promise<string | typeof UNRESOLVED_WSL_DEFAULT | null> {
  return Promise.resolve(null)
}

export function getWslHome(_distro: string): string | null {
  return null
}

export function getWslHomeAsync(_distro: string): Promise<string | null> {
  return Promise.resolve(null)
}

export function getCachedWslHome(_distro: string): string | undefined {
  return undefined
}

export function hasCachedWslHome(_distro: string): boolean {
  return false
}

export function wslHomeUnlessStopped(_distro: string): Promise<string | null> {
  return Promise.resolve(null)
}

export function listRunningWslHomeDirsUnlessStopped(): Promise<string[]> {
  return Promise.resolve([])
}

export function listLastKnownRunningWslHomeDirs(): string[] {
  return []
}

export function readRunningWslHomeDirsUnlessStopped(): Promise<{
  confirmed: boolean
  homes: string[]
}> {
  return Promise.resolve({ confirmed: true, homes: [] })
}

export function getWslDiscoveryRevision(): number {
  return 0
}

export function onWslDiscoveryChanged(_listener: () => void): () => void {
  return () => {}
}

export function onRunningWslDistrosStopped(
  _listener: (distros: string[], ...rest: unknown[]) => void,
  ..._rest: unknown[]
): () => void {
  return () => {}
}

export function holdWslStoppedWorktreeRescan(..._args: unknown[]): void {}
export function releaseWslStoppedWorktreeRescan(..._args: unknown[]): void {}
export function releaseAllWslStoppedWorktreeRescans(): void {}
export function signalWslDistroLaunched(_distro?: string): void {}
export function isWslDistroNotFoundFailure(_output: unknown): boolean {
  return false
}
export function prunePreflightWslCache(..._args: unknown[]): void {}
export function readWslDistroBootId(_distro: string): Promise<string | null> {
  return Promise.resolve(null)
}
export function explainUnregisteredWslDistroRead(
  _path: unknown,
  _error?: unknown
): Promise<Error | null> {
  return Promise.resolve(null)
}
export function trackWslDistroSeenRunning(..._args: unknown[]): {
  note: (distro?: string) => void
  release: () => void
} {
  return { note: () => {}, release: () => {} }
}
export function armWslDeferredRunningRecheck(..._args: unknown[]): void {}
export function forgetWslDeferredRecheckDistro(_distro: string): void {}
export function isWslDistroKnownUnregistered(_distro: string): boolean {
  return false
}
export function noteWslDefaultDistroWoken(..._args: unknown[]): Promise<void> {
  return Promise.resolve()
}
export function registerWslConsolePtyBackend(_backend: unknown): void {}
export function deferUntilWslDistroRunning(..._args: unknown[]): () => void {
  return () => {}
}
