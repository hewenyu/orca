import type { RuntimePtyController } from '../../terminal/lifecycle/runtime-pty-controller-contract'

export async function stopAgentPaneForRestart<Refusal extends string>(args: {
  ptyController: RuntimePtyController
  intentionalPtyStops: {
    mark: (
      ptyId: string,
      reason: 'replaced-resume' | 'replaced',
      inc: string | null
    ) => (stopped: boolean) => void
  }
  pty: { ptyId: string; worktreeId: string; incarnationId?: string | null }
  tabId: string
  leafId: string
  resumesSession: boolean
  checkBeforeStop: () => Refusal | null
}) {
  const { ptyController, pty, tabId, leafId } = args
  const refusal = args.checkBeforeStop()
  if (refusal) {
    return { ok: false, refusal, stopped: false, release: undefined } as const
  }
  const release = ptyController.claimStablePaneCreate?.({
    worktreeId: pty.worktreeId,
    connectionId: null,
    tabId,
    leafId
  })
  try {
    const settleStop = args.intentionalPtyStops.mark(
      pty.ptyId,
      args.resumesSession ? 'replaced-resume' : 'replaced',
      pty.incarnationId ?? null
    )
    let stopped = false
    try {
      stopped = (await ptyController.stopAndWait?.(pty.ptyId)) === true
    } finally {
      settleStop(stopped)
    }
    return stopped
      ? ({ ok: true, stopped, release } as const)
      : ({ ok: false, refusal: 'stop_failed', stopped, release } as const)
  } catch (error) {
    release?.()
    throw error
  }
}
