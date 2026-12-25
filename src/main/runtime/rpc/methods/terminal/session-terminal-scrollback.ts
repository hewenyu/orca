import { SessionReadTerminalScrollbackParams } from '../../../../../shared/rpc-contract/session-tabs/session-terminal-scrollback-params'
import { defineMethod } from '../../core'
import { servesWslMovedPaneHistory } from '../../../../orcad/migration/orcad-migration-wsl-destination'

// Defined statically so the params catalog types it; registration is gated per host below.
export const SESSION_TERMINAL_SCROLLBACK_METHODS = [
  // Gated by session.terminal-scrollback-read.v1: older hosts answer method-not-found.
  defineMethod({
    name: 'session.readTerminalScrollback',
    permission: 'workspace',
    share: 'not-shared',
    params: SessionReadTerminalScrollbackParams,
    handler: async (params, { runtime, localDesktopConnection }) => {
      if (!localDesktopConnection && !servesWslMovedPaneHistory()) {
        throw new Error('Local desktop required')
      }
      return runtime.readTerminalScrollbackForClient({ worktree: params.worktree, ref: params.ref })
    }
  })
]

const SCROLLBACK_METHOD_NAMES: ReadonlySet<string> = new Set(
  SESSION_TERMINAL_SCROLLBACK_METHODS.map((method) => method.name)
)

export function withoutMethodsThisHostDoesNotServe<Method extends { name: string }>(
  methods: readonly Method[]
): readonly Method[] {
  return servesWslMovedPaneHistory() || process.env.SUNSHINE_LOCAL_DESKTOP === '1'
    ? methods
    : methods.filter((method) => !SCROLLBACK_METHOD_NAMES.has(method.name))
}
