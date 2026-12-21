import { randomUUID } from 'node:crypto'
import { directorOf, launchFor, nextStep } from '../../shared/director/team'
import type {
  DirectorEvent,
  DirectorMode,
  DirectorRunView,
  TeamSettings
} from '../../shared/director/contract'
import type { DirectorRun, Session } from './session'
import { dispatchStep, parseDecision } from './turns'

export function startRun(mode: DirectorMode, goal: string, settings: TeamSettings): DirectorRun {
  return {
    id: randomUUID(),
    phase: 'planning',
    mode,
    goal,
    director: directorOf(settings.team).name,
    accepted: []
  }
}

export function runView(run: DirectorRun, settings: TeamSettings): DirectorRunView {
  const { id, goal, phase, mode, accepted, director, pending, error } = run
  return {
    id,
    goal,
    phase,
    mode,
    accepted,
    director,
    error,
    worker: pending?.worker.name,
    workerId: pending?.worker.id,
    stepId: pending?.step.id,
    pendingChanges: Boolean(pending && settings.revision !== pending.revision)
  }
}

export function record(session: Session, event: Omit<DirectorEvent, 'at' | 'runId' | 'id'>): void {
  session.events.push({ ...event, id: randomUUID(), at: Date.now(), runId: session.run?.id ?? '' })
  let count = 0
  for (let i = session.events.length - 1; i >= 0; i--) {
    count += session.events[i].text.length
    if (count > 512_000 || session.events.length - i > 200) {
      session.events.splice(0, i + 1)
      break
    }
  }
}

export function block(session: Session, run: DirectorRun, reason: string): void {
  run.phase = 'blocked'
  run.error = reason
  record(session, { kind: 'error', actor: run.director, text: reason })
}

export function receiveReport(
  session: Session,
  run: DirectorRun,
  reply: { output: string } | { failure: string }
): void {
  const task = run.pending
  if (run.phase !== 'working' || !task) {
    throw new Error('No assignment is awaiting a report.')
  }
  if ('failure' in reply) {
    task.failure = reply.failure
  } else {
    task.report = reply.output
  }
  record(session, {
    kind: task.failure ? 'error' : 'report',
    stepId: task.step.id,
    actor: task.worker.name,
    target: task.director.name,
    text: task.report ?? task.failure ?? ''
  })
  run.phase = 'reviewing'
}

export function receiveReview(session: Session, run: DirectorRun, output: string): void {
  const task = run.pending
  if (run.phase !== 'reviewing' || !task) {
    throw new Error('No assignment is awaiting review.')
  }
  const decision = parseDecision(output)
  if (decision.action === 'blocked') {
    block(session, run, decision.message)
    return
  }
  if (decision.action === 'accept' && task.report && !task.failure) {
    run.accepted.push(task.step.id)
    run.followUp = undefined
  } else if (decision.action === 'revise') {
    run.followUp = decision.message
  } else {
    throw new Error(
      'The director must inspect the delivery and explicitly accept it, request a revision, or report a blocker.'
    )
  }
  record(session, {
    kind: decision.action,
    actor: task.director.name,
    target: task.worker.name,
    stepId: task.step.id,
    text: decision.message
  })
  run.pending = undefined
  run.phase = 'planning'
}

export function receivePlan(
  session: Session,
  run: DirectorRun,
  settings: TeamSettings,
  output: string,
  edit: boolean
) {
  const { team, launches, revision } = settings
  const lead = run.pending?.director ?? directorOf(team)
  const creative = run.mode === 'create' || edit
  const decision = parseDecision(output, creative)
  if (
    edit &&
    decision.action !== 'workflow' &&
    decision.action !== 'say' &&
    decision.action !== 'blocked'
  ) {
    throw new Error('Live editing can only discuss or update the workflow.')
  }
  switch (decision.action) {
    case 'dispatch': {
      const step = dispatchStep(run, team, decision)
      const worker = team.slots.find((slot) => slot.id === step.workerId)
      if (!worker) {
        throw new Error('Unknown worker slot.')
      }
      run.pending = {
        revision,
        worker,
        step,
        director: lead,
        instruction: decision.instruction,
        brief: team.brief,
        reviewerLaunch: launchFor(lead, launches),
        workerLaunch: launchFor(worker, launches)
      }
      run.phase = 'working'
      run.followUp = undefined
      record(session, {
        kind: 'dispatch',
        actor: lead.name,
        target: worker.name,
        stepId: step.id,
        text: decision.instruction
      })
      break
    }
    case 'workflow':
      if (!creative) {
        throw new Error('Use Create mode to change the workflow.')
      }
      return decision
    case 'say':
    case 'finish':
      if (!creative && (decision.action !== 'finish' || nextStep(team, run.accepted))) {
        throw new Error('Complete all required director reviews before finishing development.')
      }
      record(session, {
        kind: decision.action === 'say' ? 'director' : 'finish',
        actor: lead.name,
        text: decision.message
      })
      if (!edit) {
        run.phase = 'done'
      }
      break
    case 'blocked':
      if (edit) {
        record(session, { kind: 'error', actor: lead.name, text: decision.message })
      } else {
        block(session, run, decision.message)
      }
      break
    case 'accept':
    case 'revise':
      throw new Error('An acceptance decision requires a pending worker delivery.')
  }
  return undefined
}
