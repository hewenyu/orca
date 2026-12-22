import { readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parseHooksJsonText } from '../../agent-hooks/installation/configuration/hooks-json-read'
import { getConfigPath } from '../hooks/hook-settings'
import { markerName, ownership } from './agent-view-binding-plan'
import { serializeClaudeAgentViewConfig } from './agent-view-config-lock'

/** Uninstall only: disabling keeps the marker so a re-enable remembers opt-outs; none will come. */
export async function forgetClaudeAgentViewMarkers(): Promise<void> {
  const configPath = getConfigPath()
  const markerPath = join(dirname(configPath), markerName)
  await serializeClaudeAgentViewConfig(configPath, async () => {
    // The writer's rolling .bak of this marker holds only Orca's own state.
    for (const path of [markerPath, `${markerPath}.bak`]) {
      const marker = parseHooksJsonText(await readFile(path, 'utf8').catch(() => '{}'))
      if (marker?.owner === ownership.owner) {
        await rm(path, { force: true })
      }
    }
  })
}
