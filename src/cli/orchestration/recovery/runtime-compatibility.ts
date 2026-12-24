import { basename } from 'node:path'
import { PERSONAL_BRAND } from '../../../shared/app-lifecycle/identity/personal-brand'
import { RuntimeClientError } from '../../runtime/connection/types'

export type CompatibilityCliCommand = 'orca' | 'orca-ide' | 'orca-dev' | 'sunshine' | 'sunshine-dev'

// A packaged launcher and a shared tool process publish SUNSHINE_CLI_COMMAND (or legacy ORCA_CLI_COMMAND) as their executable's path.
function compatibilityCommand(raw: string | undefined): CompatibilityCliCommand | undefined {
  const name = basename((raw ?? '').trim().replaceAll('\\', '/'))
    .replace(/\.(exe|cmd)$/i, '')
    .toLowerCase()
  return name === 'orca' ||
    name === 'orca-ide' ||
    name === 'orca-dev' ||
    name === 'sunshine' ||
    name === 'sunshine-dev'
    ? name
    : undefined
}

function personalPackagedCliCommand(
  platform: NodeJS.Platform = process.platform
): CompatibilityCliCommand {
  if (platform === 'win32') {
    return 'orca'
  }
  return compatibilityCommand(PERSONAL_BRAND.cliCommandName) ?? 'sunshine'
}

function personalDevCliCommand(): CompatibilityCliCommand {
  return compatibilityCommand(PERSONAL_BRAND.devCliCommandName) ?? 'sunshine-dev'
}

export function resolveCompatibilityCliCommand(
  platform: NodeJS.Platform = process.platform
): CompatibilityCliCommand {
  return (
    compatibilityCommand(resolveConfiguredCliCommand()) ??
    (isDevCliInvocation() ? personalDevCliCommand() : personalPackagedCliCommand(platform))
  )
}

export function resolvePackagedWindowsCompatibilityCommand():
  | 'orca'
  | 'orca-ide'
  | 'sunshine'
  | undefined {
  if (process.env.ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER !== '1') {
    return undefined
  }
  const command = compatibilityCommand(
    process.env[PERSONAL_BRAND.cliCommandEnvVar]?.trim() || process.env.ORCA_CLI_COMMAND
  )
  if (command === 'orca' || command === 'orca-ide' || command === 'sunshine') {
    return command
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'The packaged Sunshine launcher did not provide a valid resume command. No question was created.'
  )
}

export async function flushOrchestrationStdout(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    process.stdout.write('', (error) => {
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    })
  })
}

function isDevUserDataPath(rawPath: string | undefined): boolean {
  const normalized = (rawPath ?? '').trim().replaceAll('\\', '/').replace(/\/+$/, '')
  if (!normalized) {
    return false
  }
  const segments = normalized.split('/').filter(Boolean)
  const leaf = segments.at(-1)?.toLowerCase() ?? ''
  const parent = segments.at(-2)?.toLowerCase() ?? ''
  return (
    leaf === PERSONAL_BRAND.devUserDataDirName.toLowerCase() ||
    leaf.startsWith('orca-dev') ||
    parent === PERSONAL_BRAND.worktreeDevProfilesDirName.toLowerCase() ||
    parent === 'orca-dev-wt'
  )
}

export function isDevCliInvocation(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.ORCA_DEV_CLI_INVOCATION === '1' ||
    Boolean(env.ORCA_DEV_REPO_ROOT) ||
    isDevUserDataPath(env.ORCA_USER_DATA_PATH)
  )
}

function invokedSunshineCommand(
  argv: readonly string[] = process.argv,
  execPath: string = process.execPath
): 'sunshine' | 'sunshine-dev' | undefined {
  for (const candidate of [argv[1], argv[0], execPath]) {
    const normalized = (candidate ?? '').trim().replaceAll('\\', '/')
    if (!normalized) {
      continue
    }
    const name = basename(normalized)
      .replace(/\.(exe|cmd)$/i, '')
      .toLowerCase()
    if (name === 'sunshine-dev') {
      return 'sunshine-dev'
    }
    if (name === 'sunshine') {
      return 'sunshine'
    }
    if (normalized.toLowerCase().includes('/sunshine.app/')) {
      return isDevCliInvocation() ? 'sunshine-dev' : 'sunshine'
    }
  }
  return undefined
}

export function isUpstreamOrcaCliCommand(raw: string): boolean {
  const normalized = raw.trim().replaceAll('\\', '/')
  const lowerPath = normalized.toLowerCase()
  const name = basename(normalized)
    .replace(/\.(exe|cmd)$/i, '')
    .toLowerCase()
  if (lowerPath.includes('/orca.app/')) {
    return true
  }
  return (
    (name === 'orca' || name === 'orca-ide' || name === 'orca-dev') &&
    !lowerPath.includes('/sunshine')
  )
}

export function resolveConfiguredCliCommand(
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const sunshineConfigured = env[PERSONAL_BRAND.cliCommandEnvVar]?.trim()
  if (sunshineConfigured) {
    return sunshineConfigured
  }
  const legacyConfigured = env.ORCA_CLI_COMMAND?.trim()
  if (legacyConfigured && !isUpstreamOrcaCliCommand(legacyConfigured)) {
    return legacyConfigured
  }
  return undefined
}

export function resolveInvokedCliCommand(platform: NodeJS.Platform = process.platform): string {
  const configured = resolveConfiguredCliCommand()
  if (configured) {
    return basename(configured.replaceAll('\\', '/')).replace(/\.(exe|cmd)$/i, '')
  }
  const sunshineFromProcess = invokedSunshineCommand()
  if (sunshineFromProcess) {
    return sunshineFromProcess
  }
  if (isDevCliInvocation()) {
    return PERSONAL_BRAND.devCliCommandName
  }
  return personalPackagedCliCommand(platform)
}

// Command lines only: leaves `name:orca`, paths, `orca://`, `orca-ide` and quoted `orca` names intact.
const CLI_COMMAND_WORD = /(^|[\s`(])orca(?=\s|$)/gm
// Skip whole quoted flag values (e.g. `--environment 'run orca dev'`) so no alternative rewrites inside them.
const NEXT_STEP_CLI_COMMAND_SEGMENT =
  /((?:^|[\s(`])--?[a-zA-Z0-9][-\w]*[=\s](?:'(?:[^']|'\\'')*'|"(?:[^"\\]|\\.)*"))|(^|[`$']\s*|\b(?:Run|run)\s+|Did you mean:\s+|,\s+)orca(?=\s|$)/gm

export function withInvokedCliCommand(text: string): string {
  const command = resolveInvokedCliCommand()
  return command === 'orca'
    ? text
    : text.replace(CLI_COMMAND_WORD, (_match, prefix: string) => `${prefix}${command}`)
}

export function withInvokedCliCommandInNextStep(text: string): string {
  const command = resolveInvokedCliCommand()
  return command === 'orca'
    ? text
    : text.replace(
        NEXT_STEP_CLI_COMMAND_SEGMENT,
        (match, flagValue: string | undefined, prefix: string | undefined) =>
          flagValue !== undefined ? match : `${prefix ?? ''}${command}`
      )
}

export function withInvokedCliCommandInErrorData(data: unknown): unknown {
  if (!data || typeof data !== 'object' || !('nextSteps' in data)) {
    return data
  }
  const rawSteps = (data as { nextSteps?: unknown }).nextSteps
  if (!Array.isArray(rawSteps)) {
    return data
  }
  return {
    ...data,
    nextSteps: rawSteps.map((step) =>
      typeof step === 'string' ? withInvokedCliCommandInNextStep(step) : step
    )
  }
}
