import { homedir } from 'node:os'
import { join } from 'node:path'
import { readUserClaudeConfigDirAsSet } from '../../claude/configuration/claude-user-config-dir'
import { resolveHomeDirOverride } from '../../filesystem/home-path-expansion'
import type { ClaudeCompatibleHookSettings } from './hook-settings'

export function hookDefaultConfigDir(settings: ClaudeCompatibleHookSettings): string {
  if (settings.defaultConfigDir) {
    return settings.defaultConfigDir()
  }
  const homeDir = homedir()
  const fallback = join(homeDir, settings.configDirName)
  if (settings.configDirName !== '.claude') {
    return fallback
  }
  return resolveHomeDirOverride(readUserClaudeConfigDirAsSet(process.env), homeDir) ?? fallback
}
