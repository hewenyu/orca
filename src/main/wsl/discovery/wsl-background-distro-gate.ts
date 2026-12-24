export const WSL_STOP_CONFIRM_MAX_WAIT_MS = 5_000

export type WslRunningDistrosRead =
  | { status: 'confirmed'; distros: string[] }
  | { status: 'unavailable' }

export type WslDistroGateNote = {
  kind: 'stopped' | 'woken'
  distro: string
  shellExit?: boolean
}

export type WslDistroRunningState = 'running' | 'stopped' | 'unverifiable'

export function isWslDistroRunning(
  _distro: string,
  _options?: { startedAfter?: number }
): Promise<boolean> {
  return Promise.resolve(false)
}

export function isWslDistroRunningForBackgroundWork(
  _distro: string | null | undefined
): Promise<boolean> {
  return Promise.resolve(false)
}

export function readWslDistroRunningState(
  _distro: string,
  _options?: { startedAfter?: number; retryUnverifiable?: boolean }
): Promise<WslDistroRunningState> {
  return Promise.resolve('stopped')
}

export function listConfirmedRunningWslDistros(_options?: {
  startedAfter?: number
}): Promise<string[]> {
  return Promise.resolve([])
}

export function readConfirmedRunningWslDistros(_options?: {
  startedAfter?: number
  bypassFailureBackoff?: boolean
}): Promise<WslRunningDistrosRead> {
  return Promise.resolve({ status: 'confirmed', distros: [] })
}

export function noteWslDistroMayHaveStopped(
  _distro: string,
  _options?: { shellExit?: boolean; seen?: boolean }
): void {}

export function noteWslDistroWoken(_distro: string, _actStartedAt?: number): void {}
export function noteWslDistroLaunched(_distro: string): void {}
export function noteWslDistrosRunning(_distros: readonly string[]): void {}

export function onWslDistroGateNote(_listener: (note: WslDistroGateNote) => void): () => void {
  return () => {}
}

export function deferUntilWslDistroRunning(..._args: unknown[]): () => void {
  return () => {}
}

export function settledWslRunningReadAnchor(
  _distro: string,
  _startedAfter: number | undefined
): Promise<number | undefined> {
  return Promise.resolve(undefined)
}

export function confirmWslRunningReadAnchor(
  _distro: string,
  _anchor: number | undefined,
  _waitUntil?: number
): Promise<number | 'capped' | undefined> {
  return Promise.resolve(undefined)
}

export function wasWslDistroLastSeenRunningSettled(
  _distro: string,
  _options?: { maxAgeMs?: number }
): boolean {
  return false
}

export function wasWslDistroStartedByActSince(_distro: string, _since: number): boolean {
  return false
}

export function runAsWslUserAct<T>(
  _distro: string | null | readonly (string | null)[],
  act: () => Promise<T>
): Promise<T> {
  return act()
}

export function isWslUserActFor(_distro: string): boolean {
  return false
}

export function outsideWslUserAct<T>(work: () => T): T {
  return work()
}
