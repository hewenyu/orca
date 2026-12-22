import type { ClaudeRuntimeAuthPreparation } from '../../../claude/configuration/claude-launch-context'

/** System provenance preserves the explicit agent overlay; managed provenance pins its own home. */
export function claudeLaunchDestinationHome<T extends string | undefined>(
  preparation: Pick<ClaudeRuntimeAuthPreparation, 'provenance' | 'configDir'>,
  launchEnv: NodeJS.ProcessEnv,
  systemDefaultHome: T
): string | T {
  return preparation.provenance === 'system'
    ? launchEnv.CLAUDE_CONFIG_DIR?.trim() || systemDefaultHome
    : preparation.configDir
}
