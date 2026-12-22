import { basename } from 'node:path'
import { directorOf, launchFor } from '../../shared/director/team'
import {
  isActive,
  type DirectorCommand,
  type DirectorView,
  type TeamSettings
} from '../../shared/director/contract'
import { assertRevision, type DirectorFiles } from './files'
import type { RunTurn, TurnRequest } from './launch'
import { failureMessage, type DirectorRun, type Session } from './session'
import {
  block,
  receivePlan,
  receiveReport,
  receiveReview,
  record,
  runView,
  startRun
} from './transitions'
import { invokeTurn } from './invoke'

type Role = TurnRequest['role']
type Result = { output: string } | { failure: string }
type Lane = 'director' | 'worker'

type Dependencies = {
  files: DirectorFiles
  invoke: RunTurn
  context: (cwd: string, signal: AbortSignal) => Promise<string>
  publish: (view: DirectorView) => void
}

export class DirectorWorkspace {
  private settings: TeamSettings
  private session: Session = { version: 1, events: [] }
  private configError?: string
  private edit?: string
  private sequence = 0
  private readonly active = new Map<Lane, AbortController>()
  private tail = Promise.resolve()

  private constructor(private readonly deps: Dependencies) {
    this.settings = deps.files.defaults()
  }

  static async open(deps: Dependencies): Promise<DirectorWorkspace> {
    const workspace = new DirectorWorkspace(deps)
    workspace.session = await deps.files.restore()
    await workspace.refresh()
    const run = workspace.session.run
    if (run && isActive(run.phase)) {
      if (run.phase === 'working' && run.pending) {
        run.pending.failure =
          'Interrupted before a report was received. Inspect the worktree before requesting a retry.'
      }
      block(
        workspace.session,
        run,
        'Yueban IDE restarted. Continue with the director to inspect any unfinished work.'
      )
      await workspace.persist()
    }
    return workspace
  }

  // Serialize UI mutations and completions, never a live CLI call.
  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = this.tail.then(action)
    this.tail = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  request(command: DirectorCommand): Promise<DirectorView> {
    return this.enqueue(async () => {
      await this.refresh()
      if (command.action === 'read') {
        return this.view()
      }
      const run = this.session.run
      if (command.action === 'stop') {
        if (!run || command.runId !== run.id || (!isActive(run.phase) && run.phase !== 'blocked')) {
          throw new Error('No matching run to stop.')
        }
        this.shutdown()
        run.phase = 'stopped'
        run.pending = undefined
        run.error = undefined
      } else {
        if (this.configError) {
          throw new Error(this.configError)
        }
        if (command.action === 'save') {
          this.settings = await this.deps.files.save(
            command.revision,
            command.team,
            command.launches
          )
        } else if (command.action === 'resume') {
          if (run?.phase !== 'blocked' || run.id !== command.runId || this.edit) {
            throw new Error('This run is not waiting for input.')
          }
          // An explicit resume can repair the local launch path. Never substitute a new reviewer.
          const current = directorOf(this.settings.team)
          const original = run.pending?.director
          if (run.pending && current.id === original?.id && current.harness === original.harness) {
            run.pending.reviewerLaunch = launchFor(current, this.settings.launches)
          }
          run.phase = run.pending ? 'reviewing' : 'planning'
          run.error = undefined
          if (command.text) {
            run.followUp = command.text
            record(this.session, { kind: 'human', actor: '', text: command.text })
          }
        } else {
          assertRevision(command.revision, this.settings)
          this.begin(command, run)
        }
      }
      await this.advance()
      return this.view()
    })
  }

  shutdown(): void {
    this.edit = undefined
    for (const controller of this.active.values()) {
      controller.abort()
    }
    this.active.clear()
  }

  private begin(command: Extract<DirectorCommand, { action: 'send' }>, run?: DirectorRun): void {
    const { mode, text } = command
    if (run && (isActive(run.phase) || run.phase === 'blocked')) {
      if (mode !== 'create' || run.mode !== 'dev' || this.edit) {
        throw new Error('A run is already in progress.')
      }
      this.edit = text
    } else {
      if (mode === 'dev' && (!this.settings.saved || !this.settings.team.steps.length)) {
        throw new Error('Save a workflow with at least one step in Create mode first.')
      }
      this.session.run = startRun(mode, text, this.settings)
    }
    record(this.session, { kind: 'human', actor: '', text })
  }

  private async refresh(): Promise<void> {
    try {
      this.settings = await this.deps.files.load()
      this.configError = undefined
    } catch (error) {
      this.configError = failureMessage(error)
    }
  }

  private view(): DirectorView {
    const { run, events } = this.session
    return {
      ...this.settings,
      worktree: basename(this.deps.files.cwd),
      run: run && runView(run, this.settings),
      events,
      editing: Boolean(this.edit),
      configError: this.configError,
      sequence: this.sequence
    }
  }

  private async persist(): Promise<void> {
    await this.deps.files.checkpoint(JSON.stringify(this.session))
  }

  private async advance(): Promise<void> {
    const { run } = this.session
    if (run?.phase === 'planning' && !this.active.has('director')) {
      const missing =
        run.mode === 'dev' &&
        (!this.settings.saved || (!this.settings.team.steps.length && !run.accepted.length))
      if (this.configError || missing) {
        block(
          this.session,
          run,
          this.configError ?? 'Restore the saved workflow before continuing.'
        )
      } else {
        run.director = directorOf(this.settings.team).name
      }
    }
    try {
      await this.persist()
    } catch (error) {
      if (run && !this.active.has('worker')) {
        block(this.session, run, failureMessage(error))
      }
      this.edit = undefined
      throw error
    } finally {
      this.sequence++
      this.deps.publish(this.view())
    }
    if (!run) {
      return
    }
    if (run.phase === 'working' && !this.active.has('worker')) {
      this.launch('worker', run)
    }
    if (this.active.has('director')) {
      return
    }
    if (this.edit) {
      this.launch('edit', run)
    } else if (run.phase === 'planning') {
      this.launch('plan', run)
    } else if (run.phase === 'reviewing') {
      this.launch('review', run)
    }
  }

  private launch(role: Role, run: DirectorRun): void {
    const lane = role === 'worker' ? 'worker' : 'director'
    const controller = new AbortController()
    this.active.set(lane, controller)
    const settings = this.settings
    const finish = (result: Result) =>
      this.enqueue(async () => {
        if (this.active.get(lane) !== controller || this.session.run !== run) {
          return
        }
        this.active.delete(lane)
        await this.refresh()
        try {
          await this.apply(role, run, result, settings)
        } catch (error) {
          if (role === 'edit') {
            record(this.session, {
              kind: 'error',
              actor: run.pending?.director.name ?? directorOf(settings.team).name,
              text: failureMessage(error)
            })
          } else {
            block(this.session, run, failureMessage(error))
          }
        }
        if (role === 'edit') {
          this.edit = undefined
        }
        await this.advance()
      })
    void invokeTurn(this.deps, this.session, this.edit, role, run, settings, controller.signal)
      .then(
        (output) => finish({ output }),
        (error: unknown) => finish({ failure: failureMessage(error) })
      )
      .catch((error: unknown) => console.error('[director] Cannot persist the run', error))
  }

  private async apply(
    role: Role,
    run: DirectorRun,
    result: Result,
    settings: TeamSettings
  ): Promise<void> {
    if (role === 'worker') {
      receiveReport(this.session, run, result)
      return
    }
    if (
      role === 'plan' &&
      (this.edit || this.settings.revision !== settings.revision || this.configError)
    ) {
      return
    }
    if ('failure' in result) {
      throw new Error(result.failure)
    }
    if (role === 'review') {
      receiveReview(this.session, run, result.output)
      return
    }
    const workflow = receivePlan(this.session, run, settings, result.output, role === 'edit')
    if (workflow) {
      const team = { ...settings.team, brief: workflow.brief, steps: workflow.steps }
      this.settings = await this.deps.files.save(settings.revision, team, settings.launches)
      record(this.session, {
        kind: 'plan',
        actor: run.pending?.director.name ?? directorOf(team).name,
        text: workflow.message
      })
      if (role === 'plan') {
        run.phase = 'done'
      }
    }
  }
}
