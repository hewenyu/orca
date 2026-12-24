import { restoreOrStripOverlayEnv } from '../../../../shared/agent-launch/startup/agent-overlay-env'
import type { BuildPtyHostEnvOptions } from './types'

type OpenCodeSourceConfig = {
  inheritedEnv: NodeJS.ProcessEnv
  directory: string | undefined
}

export function captureOpenCodeSourceConfig(
  _env: Record<string, string>,
  _userDataPath: string
): OpenCodeSourceConfig {
  return { inheritedEnv: {}, directory: undefined }
}

export function applyOpenCodeStatusPluginEnv(
  _id: string,
  env: Record<string, string>,
  config: OpenCodeSourceConfig,
  _options: Pick<
    BuildPtyHostEnvOptions,
    | 'launchAgent'
    | 'agentStatusHooksEnabled'
    | 'disabledTuiAgents'
    | 'isWsl'
    | 'shellPath'
    | 'agentsOnPath'
  >,
  _command: string | undefined
): 'opencode' | 'opencode2' | null {
  restoreOrStripOverlayEnv(
    env,
    {
      primary: 'OPENCODE_CONFIG_DIR',
      overlay: 'ORCA_OPENCODE_CONFIG_DIR',
      source: 'ORCA_OPENCODE_SOURCE_CONFIG_DIR',
      preserveExplicitPrimary: true
    },
    config.inheritedEnv
  )
  delete env.ORCA_OPENCODE_AGENT
  return null
}
