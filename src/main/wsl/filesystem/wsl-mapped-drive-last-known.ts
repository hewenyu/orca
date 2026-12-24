export type WslMappedDriveAnswer = {
  letter: string
  share: string | null
  at: number
  lookup?: 'read' | 'failed'
}

export function isWslShare(_share: string | null): _share is string {
  return false
}

export function isWslBackedPath(_path: string): boolean {
  return false
}

export function wslMappedDriveDistroForPath(_path: string): string | null {
  return null
}

export function wslMappedDriveLastKnownShare(
  _letter: string,
  _maxAgeMs?: number,
  _now?: number
): WslMappedDriveAnswer | null {
  return null
}

export function wslMappedDriveLetterForCheck(_path: string): string | null {
  return null
}

export function wslMappedDriveAnswers(): WslMappedDriveAnswer[] {
  return []
}

export function noWslForMappedDrives(): boolean {
  return true
}

export function refreshWslMappedDriveForUserAct(_path: string): Promise<void> {
  return Promise.resolve()
}

export function reverifyWslMappedDrive(_letter: string): Promise<WslMappedDriveAnswer | null> {
  return Promise.resolve(null)
}

export function reverifyWslMappedDriveFromGate(_path: string): void {}

export function classifyDriveLetters(..._args: unknown[]): Promise<Map<string, string>> {
  return Promise.resolve(new Map())
}

export function driveLetterClassifiedAt(_letter: string): number | null {
  return null
}
