import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { withoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import { CLAUDE_NON_SUBSCRIPTION_ENV } from '../structured/lifecycle/claude-structured-acquisition-message'
import { readClaudeGlobalConfig } from './claude-global-config'
import { claudeManagedSettingsFile } from './claude-managed-settings-file'
import { withoutRejectedClaudeApiKey } from './claude-rejected-api-key'
import { readUserClaudeConfigDir } from '../../claude-accounts/profiles/claude-profile-paths'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { hostShellEnvironment } from '../../runtime/agent-session/environment/structured-agent-shell-environment'

const settingsSchema = lazyZodSchema(() =>
  z.object({
    env: z.record(z.string(), z.unknown()).optional(),
    apiKeyHelper: z.unknown().optional()
  })
)

const BILLING_ENV = [
  ...CLAUDE_NON_SUBSCRIPTION_ENV.filter((name) => name !== 'CLAUDE_CODE_OAUTH_TOKEN'),
  'CLAUDE_CODE_USE_FOUNDRY'
]

export type ClaudeSettingsFile = { env: Record<string, string>; apiKeyHelper?: unknown }

export async function readClaudeSettingsFile(path: string): Promise<ClaudeSettingsFile> {
  try {
    const settings = settingsSchema.safeParse(
      JSON.parse(withoutByteOrderMark(await readFile(path, 'utf8')))
    ).data
    const env = Object.fromEntries(
      Object.entries(settings?.env ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    )
    return { env, apiKeyHelper: settings?.apiKeyHelper }
  } catch {
    return { env: {} }
  }
}

export async function claudeUsesNonSubscriptionAuth(
  configDir?: string,
  launchEnv?: Record<string, string>
): Promise<boolean> {
  const userDir = launchEnv
    ? readUserClaudeConfigDir(launchEnv)
    : (getClaudeProfileRouter()?.userConfigDir() ?? readUserClaudeConfigDir(process.env))
  const configEnv = launchEnv ?? (userDir ? { CLAUDE_CONFIG_DIR: userDir } : {})
  const [shellEnv, user, managed, globalConfig] = await Promise.all([
    launchEnv ?? hostShellEnvironment(true).catch(() => ({})),
    readClaudeSettingsFile(
      join(configDir || userDir || join(homedir(), '.claude'), 'settings.json')
    ),
    readClaudeSettingsFile(claudeManagedSettingsFile(launchEnv)),
    readClaudeGlobalConfig(configEnv)
  ])
  if (
    [user, managed, globalConfig ?? {}].some((settings) => isSet(settings.apiKeyHelper)) ||
    isSet(globalConfig?.primaryApiKey)
  ) {
    return true
  }
  const effective = new Map<string, unknown>()
  for (const env of [launchEnv ? {} : process.env, shellEnv, user.env, managed.env]) {
    for (const [key, value] of Object.entries(env)) {
      effective.set(key, value)
    }
  }
  for (const name of BILLING_ENV) {
    const value = effective.get(name)
    if (typeof value === 'string' && (await inUse(name, value))) {
      return true
    }
  }
  return false

  async function inUse(name: string, value: string): Promise<boolean> {
    if (name.startsWith('CLAUDE_CODE_USE_')) {
      return isTruthy(value)
    }
    if (name !== 'ANTHROPIC_API_KEY') {
      return isSet(value)
    }
    const env = await withoutRejectedClaudeApiKey({ ...configEnv, ANTHROPIC_API_KEY: value })
    return isSet(env.ANTHROPIC_API_KEY)
  }
}

function isSet(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

function isTruthy(value: string): boolean {
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
}
