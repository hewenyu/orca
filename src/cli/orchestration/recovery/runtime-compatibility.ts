import { basename } from 'node:path'

export function isDevCliInvocation(): boolean {
  return (
    process.env.ORCA_DEV_CLI_INVOCATION === '1' ||
    (process.env.ORCA_USER_DATA_PATH?.includes('yueban-dev') ?? false)
  )
}

// ORCA_CLI_COMMAND is inherited by IDE children, including sessions created before a rename.
export function resolveInvokedCliCommand(): string {
  const configured = basename((process.env.ORCA_CLI_COMMAND ?? '').trim().replaceAll('\\', '/'))
    .replace(/\.(exe|cmd)$/i, '')
    .toLowerCase()
  if (['yueban', 'yueban-ide', 'yueban-dev'].includes(configured)) {
    return configured
  }
  if (isDevCliInvocation()) {
    return 'yueban-dev'
  }
  return process.platform === 'linux' && process.env.ELECTRON_RUN_AS_NODE === '1'
    ? 'yueban-ide'
    : 'yueban'
}

// Command lines only: leaves `name:orca`, paths, `orca://`, `orca-ide` and quoted `orca` names intact.
const CLI_COMMAND_WORD = /(^|[\s`(])orca(?=\s|$)/gm
// Skip whole quoted flag values (e.g. `--environment 'run orca dev'`) so no alternative rewrites inside them.
const NEXT_STEP_CLI_COMMAND_SEGMENT =
  /((?:^|[\s(`])--?[a-zA-Z0-9][-\w]*[=\s](?:'(?:[^']|'\\'')*'|"(?:[^"\\]|\\.)*"))|(^|[`$']\s*|\b(?:Run|run)\s+)orca(?=\s|$)/gm

export function withInvokedCliCommand(text: string): string {
  const command = resolveInvokedCliCommand()
  return text.replace(CLI_COMMAND_WORD, (_match, prefix: string) => `${prefix}${command}`)
}

export function withInvokedCliCommandInNextStep(text: string): string {
  const command = resolveInvokedCliCommand()
  return text.replace(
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
