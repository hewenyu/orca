import type { WslUncPathInfo as WslPathInfo } from '../../../shared/file-access/wsl-paths'

export function parseWslPath(_windowsPath: string): WslPathInfo | null {
  return null
}

export function isWslPath(_path: string): boolean {
  return false
}

export function wslUncDirectoryExistsAsync(_uncPath: string): Promise<boolean | null> {
  return Promise.resolve(null)
}

export function resolveWslGuestRealDirAsync(
  _distro: string,
  _guestDir: string
): Promise<string | null> {
  return Promise.resolve(null)
}
