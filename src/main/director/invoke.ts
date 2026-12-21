import { directorOf, launchFor } from '../../shared/director/team'
import type { TeamSettings } from '../../shared/director/contract'
import type { DirectorFiles } from './files'
import type { RunTurn, TurnRequest } from './launch'
import type { DirectorRun, Session } from './session'
import { planningPrompt, reviewPrompt, workerPrompt } from './turns'

type Role = TurnRequest['role']

export async function invokeTurn(
  deps: {
    invoke: RunTurn
    files: DirectorFiles
    context: (cwd: string, signal: AbortSignal) => Promise<string>
  },
  session: Session,
  edit: string | undefined,
  role: Role,
  run: DirectorRun,
  settings: TeamSettings,
  signal: AbortSignal
): Promise<string> {
  const task = run.pending
  if (role === 'worker' && task) {
    return deps.invoke({
      role,
      slot: task.worker,
      launch: task.workerLaunch,
      signal,
      prompt: workerPrompt(run.goal, task)
    })
  }
  const repository = await deps.context(deps.files.cwd, signal)
  signal.throwIfAborted()
  const { events } = session
  if (role === 'review' && task) {
    return deps.invoke({
      role,
      slot: task.director,
      launch: task.reviewerLaunch,
      signal,
      prompt: reviewPrompt(run, task, repository, events)
    })
  }
  if (role !== 'plan' && role !== 'edit') {
    throw new Error('Missing worker assignment.')
  }
  // Until handoff the proposed director may itself still be the active worker.
  const slot = task?.director ?? directorOf(settings.team)
  return deps.invoke({
    role,
    slot,
    launch: task?.reviewerLaunch ?? launchFor(slot, settings.launches),
    signal,
    prompt: planningPrompt(
      { team: settings.team, repository, run, events },
      role === 'edit' ? edit : undefined
    )
  })
}
