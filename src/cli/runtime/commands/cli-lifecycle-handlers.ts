import type { CommandHandler } from '../../dispatch/dispatch'
import { formatCliStatus, formatCliStatus as formatStatus } from '../status/cli-status-format'
import { printResult } from '../../output/command-result-output'
import { RuntimeClientError } from '../connection/types'
import { resolveCliStatusCaller } from '../status/status-caller'
import type { ClaimResult } from '../../../shared/window-ownership/window-ownership-contracts'
import { resolveOpenNewWindowClaim } from '../../windows/open-new-window-target'

export const CORE_HANDLERS: Record<string, CommandHandler> = {
  open: async ({ flags, client, cwd, json }) => {
    const newWindow = flags.get('new-window') === true
    const hasTarget =
      flags.has('target') || flags.has('project') || flags.has('worktree') || flags.has('host')
    if (!newWindow) {
      if (hasTarget) {
        throw new RuntimeClientError(
          'invalid_argument',
          'Pass --new-window to open a project or workspace in a new window. Usage: orca open --new-window [<project|workspace>]'
        )
      }
      const result = await client.openOrca()
      printResult(result, json, formatCliStatus)
      return
    }
    const status = await client.getCliStatus()
    if (!status.result.runtime.reachable) {
      await client.openOrca()
    }
    const { claim, label } = await resolveOpenNewWindowClaim({ flags, client, cwd })
    const claimed = await client.call<ClaimResult>('window.claim', {
      item: claim,
      target: 'new-window',
      select: true
    })
    if (!claimed.result.ok) {
      throw new RuntimeClientError(
        claimed.result.code,
        claimed.result.message ??
          `Could not open ${claim.kind} "${label}" in a new window (${claimed.result.code}).`
      )
    }
    const windowKey = claimed.result.windowKey
    printResult(
      {
        ...claimed,
        result: {
          ok: true as const,
          windowKey,
          kind: claim.kind,
          label,
          claim
        }
      },
      json,
      (result) => `Opened ${result.kind} "${result.label}" in window ${result.windowKey}`
    )
  },
  status: async ({ client, json }) => {
    const result = await client.getCliStatus({ probe: true })
    if (!json && !result.result.runtime.reachable) {
      process.exitCode = 1
    }
    const caller = result.result.runtime.reachable
      ? await resolveCliStatusCaller(client)
      : undefined
    printResult(
      caller === undefined ? result : { ...result, result: { ...result.result, caller } },
      json,
      formatStatus
    )
  }
}
