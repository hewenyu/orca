import type { ProcessSpec } from '@orca/process-host/process-spec'

export const WSL_CHANNEL_CLOSE_GRACE_MS = 2_000
export const WSL_MANAGED_CLI_PATH_RESTORE = ''

export type WslSpec = {
  program?: string
  args?: readonly string[]
  script?: string
  shell?: string
  shellCommand?: string
  distro?: string
  user?: string
  cwd?: string
  env?: Record<string, string | undefined>
  timeoutMs?: number
  stdin?: string | Buffer
  input?: string | Buffer
  signal?: AbortSignal
  loginPath?: 'none' | 'preferred' | 'required'
  maxOutputBytes?: number
}

export type WslResult = {
  code: number | null
  signal?: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  pathResolved?: boolean
  environmentResolved?: boolean
  outputTruncated?: boolean
}

export async function runWslProcess(_spec: WslSpec): Promise<WslResult> {
  return {
    code: 1,
    signal: null,
    stdout: '',
    stderr: 'WSL is unavailable on macOS',
    timedOut: false,
    pathResolved: false,
    environmentResolved: false,
    outputTruncated: false
  }
}

export function resolveWslInteropSpawnCwd(): string | undefined {
  return undefined
}

export function resolveWslInteropSpawnCwdAsync(): Promise<string | undefined> {
  return Promise.resolve(undefined)
}

export function resolveWslExecutablePath(): string {
  return 'wsl.exe'
}

export function resolveWslExecutablePathAsync(): Promise<string> {
  return Promise.resolve('wsl.exe')
}

export function describeWslProcessFailure(
  _result: { code?: number | null; stderr?: string; timedOut?: boolean },
  fallback = 'WSL command failed'
): string {
  return fallback
}

export function isWslHostFailureExitCode(_code: number | null | undefined): boolean {
  return false
}

export function readWslHostDiagnostic(_stderr: string): string {
  return ''
}

export function closeWslProcessAfterEofGrace(_child: unknown): void {}

export function waitForWslProcessesInCloseGrace(): Promise<void> {
  return Promise.resolve()
}

export async function runWslGuestNodeHelper(_options: unknown): Promise<string> {
  return ''
}

export function wslExeProcessSpec(_args: readonly string[], _timeoutMs?: number): ProcessSpec {
  return { program: 'wsl.exe', args: [..._args] }
}

export function wslExeStdout(result: { stdout: string }): string {
  return result.stdout
}

export type WslGuestPaneProcess = {
  pid: number
  ppid: number
  comm: string
  cwd: string
}

export function readWslGuestPaneProcesses(..._args: unknown[]): Promise<WslGuestPaneProcess[]> {
  return Promise.resolve([])
}

export function paneShells(..._args: unknown[]): WslGuestPaneProcess[] {
  return []
}

export const wslInteropHealthMonitor = {
  start(): void {},
  stop(): void {},
  noteActivity(..._args: unknown[]): void {},
  noteShellLaunch(..._args: unknown[]): void {}
}

export function invalidateWslGuestEnvironment(..._args: unknown[]): void {}

export function deleteWslFishHistoryFile(..._args: unknown[]): Promise<string | undefined> {
  return Promise.resolve(undefined)
}
