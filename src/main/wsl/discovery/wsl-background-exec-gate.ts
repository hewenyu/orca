import type { BlockedWslDistro } from '../filesystem/wsl-unc-access-gate'

export function blockedWslDistroForExec(
  _distro: string | null | undefined
): Promise<BlockedWslDistro | null> {
  return Promise.resolve(null)
}

export function assertWslDistroRunningForExec(_distro: string | null | undefined): Promise<void> {
  return Promise.resolve()
}

export function runAsWslLaunchUserAct<T>(
  _launch: { isWsl: boolean; passiveRestore: boolean; distro: string | null | undefined },
  act: () => Promise<T>
): Promise<T> {
  return act()
}

export function runAsWslExecUserAct<T>(
  _distro: string | null | undefined,
  act: () => Promise<T>
): Promise<T> {
  return act()
}
