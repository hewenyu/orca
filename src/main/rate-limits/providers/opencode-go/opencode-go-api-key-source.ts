export type OpenCodeGoApiKeyTier =
  | 'settings'
  | 'environment'
  | 'opencode-auth-content'
  | 'opencode-auth-file'
  | 'opencode-credential-database'

export type OpenCodeGoApiKeyResolution =
  | { status: 'found'; key: string; tier: OpenCodeGoApiKeyTier }
  | { status: 'found'; key: string; tier: 'opencode-console-login'; orgId: string }
  | { status: 'missing' }
  | { status: 'credential-database-unreadable' }

export type OpenCodeCredentialDatabaseGoKeyRead =
  | { status: 'found'; key: string }
  | { status: 'missing' | 'unreadable'; consoleLogin?: { key: string; orgId: string } }

export type OpenCodeCredentialBackend = 'v1' | 'v2'

export function getOpenCodeAuthFilePath(
  _environment: NodeJS.ProcessEnv = process.env,
  _homeDirectory?: string
): string {
  return ''
}

export function readOpenCodeAuthFileGoKey(
  _environment: NodeJS.ProcessEnv = process.env,
  _homeDirectory?: string
): string | null {
  return null
}

export async function readOpenCodeCredentialDatabaseGoKey(
  _environment: NodeJS.ProcessEnv = process.env
): Promise<OpenCodeCredentialDatabaseGoKeyRead> {
  return { status: 'missing' }
}

export async function resolveOpenCodeGoApiKey(_input: {
  settingsOverride?: string
  environment?: NodeJS.ProcessEnv
  backend?: OpenCodeCredentialBackend
  cwd?: string
}): Promise<OpenCodeGoApiKeyResolution> {
  return { status: 'missing' }
}
