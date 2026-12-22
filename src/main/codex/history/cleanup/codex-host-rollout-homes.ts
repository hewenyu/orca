import { dirname, isAbsolute } from 'node:path'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { configuredAdditionalCodexHomePaths } from '../../../ai-vault/discovery/ai-vault-scan-roots'
import { codexHomeSessionsDir } from '../../../ai-vault/discovery/session-scanner-roots'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { resolveHostCodexSessionSourceHome } from '../rollouts/codex-session-source-home'

function uniqueHostHomes(candidates: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>()
  const homes: string[] = []
  for (const home of candidates) {
    if (!home || !isAbsolute(home) || parseWslUncPath(home)) {
      continue
    }
    const key = normalizeRuntimePathForComparison(home)
    if (!seen.has(key)) {
      seen.add(key)
      homes.push(home)
    }
  }
  return homes
}

// Use only the CLI's own history directories and folders the user explicitly configured.
export function listHostCodexRolloutHomeSources(
  settings: Pick<GlobalSettings, 'codexSessionSourceHome'>
): string[] {
  return uniqueHostHomes([
    dirname(codexHomeSessionsDir()),
    getSystemCodexHomePath(),
    ...configuredAdditionalCodexHomePaths(),
    resolveHostCodexSessionSourceHome(settings)
  ])
}

export async function listHostCodexRolloutHomes(
  settings: Pick<GlobalSettings, 'codexSessionSourceHome'>
): Promise<{ homes: string[]; protectedRoots: string[] }> {
  const importFolder = resolveHostCodexSessionSourceHome(settings)
  return {
    // The import folder may contain a second copy of a chat but is never a deletion target.
    homes: listHostCodexRolloutHomeSources({}),
    // Kept even inside WSL: a host folder can link into it.
    protectedRoots:
      importFolder && (isAbsolute(importFolder) || parseWslUncPath(importFolder))
        ? [importFolder]
        : []
  }
}
