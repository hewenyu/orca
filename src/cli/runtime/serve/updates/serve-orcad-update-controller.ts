import type { ChildProcess } from 'node:child_process'
import type { ServeRuntimeSelection } from '../../../../shared/remote-runtime/serve-supervisor/orcad-local-serve-selection'
import type { ServeOrcaAppArgs } from '../../../../shared/remote-runtime/serve-supervisor/orcad-serve-argv'

export type SupervisedOrcadOutcome = 'none' | 'stop' | 'again' | 'activated'

export type SupervisedOrcadUpdate = {
  runGeneration: (appImageRelaunchTarget: string | null) => Promise<number>
  takeOutcome: () => SupervisedOrcadOutcome
  close: () => Promise<void>
}

export async function createSupervisedOrcadUpdateForLaunch(_options: {
  arch: 'x64' | 'arm64'
  appRoot: string
  userDataPath: string
  args: ServeOrcaAppArgs
  baseEnv: NodeJS.ProcessEnv
  webClientRoot?: string
  speechRecognizerDir?: string
  appImagePath?: string
  serve: (
    slot: Extract<ServeRuntimeSelection, { kind: 'orcad' }> | null,
    onChild: (child: ChildProcess) => void,
    appImageRelaunchTarget: string | null
  ) => Promise<number>
}): Promise<SupervisedOrcadUpdate | null> {
  return null
}
