import { resolveCliCommand } from '../../../shared/shell/command-resolution/node-cli-command-resolution'
import {
  resolveCliCommandAsync,
  type AsyncResolveCommandOptions
} from '../../../shared/shell/command-resolution/node-cli-command-async-resolution'

export function isWslGuestProcess(
  _env?: NodeJS.ProcessEnv,
  _platform?: NodeJS.Platform,
  _interopRegistered?: () => boolean
): boolean {
  return false
}

export function isWslGuestProcessAsync(
  _env?: NodeJS.ProcessEnv,
  _platform?: NodeJS.Platform
): Promise<boolean> {
  return Promise.resolve(false)
}

export function isWslHostOrcadProcess(
  _env?: NodeJS.ProcessEnv,
  _platform?: NodeJS.Platform,
  _interopRegistered?: () => boolean
): boolean {
  return false
}

export function isWslHostOrcadProcessAsync(): Promise<boolean> {
  return Promise.resolve(false)
}

export function isUnderWindowsDriveMount(_dir: string, _mounts: readonly string[]): boolean {
  return false
}

export function withoutWindowsDriveMountDirs(
  pathValue: string,
  _mounts: readonly string[]
): string {
  return pathValue
}

export function readGuestWindowsDriveMounts(): readonly string[] {
  return []
}

export function readGuestWindowsDriveMountsAsync(): Promise<readonly string[]> {
  return Promise.resolve([])
}

export function guestNativePathEnv(
  pathEnv: string | null | undefined,
  _mounts?: readonly string[]
): string | null | undefined {
  return pathEnv
}

export function guestNativeSpawnEnv(
  env: NodeJS.ProcessEnv,
  _mounts?: readonly string[]
): NodeJS.ProcessEnv {
  return env
}

export function resolveGuestNativeProgram(
  command: string,
  options: NonNullable<Parameters<typeof resolveCliCommand>[1]>,
  resolve: typeof resolveCliCommand = resolveCliCommand,
  _mounts?: readonly string[]
): string | null {
  return resolve(command, options)
}

export function resolveGuestNativeProgramAsync(
  command: string,
  options: AsyncResolveCommandOptions,
  _mounts?: readonly string[]
): Promise<string | null> {
  return resolveCliCommandAsync(command, options)
}
