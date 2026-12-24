import { realpathWithoutArchiveLock } from '../../filesystem/asar-transparent-fs'

export function wslUncDriveFsPath(_path: string, _platform?: NodeJS.Platform): string | null {
  return null
}

export function windowsFsPath(path: string, _platform?: NodeJS.Platform): string {
  return path
}

export function realpathAcrossWslDriveMount(
  path: string,
  deps: { realpath: (path: string) => Promise<string>; platform?: NodeJS.Platform } = {
    realpath: realpathWithoutArchiveLock
  }
): Promise<string> {
  return deps.realpath(path)
}
