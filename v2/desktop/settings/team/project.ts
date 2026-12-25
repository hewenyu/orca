import { untracked, signal, cleanup, effect, computed, Clipboard } from 'nsh'
import type { Desktop } from '../../shell/desktop'
import { record } from '../../shell/records'
import { tr } from '../../i18n/language'
import { editor, slotsFrom } from './roster'

type Data = Record<string, unknown>
function snapshot(data: unknown) {
  if (
    !record(data) ||
    !record(data.state) ||
    !record(data.effectiveRoster) ||
    !Array.isArray(data.effectiveRoster.slots) ||
    typeof data.hasProjectOverride !== 'boolean' ||
    typeof data.configPath !== 'string'
  ) {
    throw new Error(tr('The project configuration is unavailable.'))
  }
  return {
    path: data.configPath,
    override: data.hasProjectOverride,
    state: data.state,
    slots: slotsFrom(data.effectiveRoster.slots),
    config: data.config,
    workflow: data.effectiveRoster.workflow,
    leaderPrompt: typeof data.leaderPrompt === 'string' ? data.leaderPrompt : '',
    invalid: typeof data.parseError === 'string' ? data.parseError : '',
    issues: Array.isArray(data.rosterIssues) ? data.rosterIssues.join('\n') : ''
  }
}

export function projectTeam(app: Desktop, path: string) {
  const data = signal<ReturnType<typeof snapshot>>()
  const live = signal<Data>({})
  const pending = signal(false)
  const error = signal('')
  const revision = () => Number(live().latestConfigRevision ?? 0)
  const run = computed(() => {
    const current = live().activeDevRun
    return record(current) ? current : undefined
  })
  const flight = () => {
    const work = run()?.inFlightWorkerDispatchIds
    return Array.isArray(work) ? work.length : 0
  }
  let closed = false
  let generation = 0
  let running = false
  let requested = false
  async function call(name: string, args: Data = {}) {
    return snapshot(await app.client.call(`personal.${name}`, { repoPath: path, ...args }))
  }
  function install(view: ReturnType<typeof snapshot>) {
    if (closed) {
      return
    }
    data.set(view)
    live.set(view.state)
    error.set('')
  }
  async function refresh() {
    if (closed) {
      return
    }
    if (pending() || running) {
      requested = true
      return
    }
    running = true
    const current = ++generation
    try {
      const view = await call('getRepoSnapshot')
      if (generation === current) {
        install(view)
      }
    } catch (e) {
      if (!closed && generation === current) {
        error.set(e instanceof Error ? e.message : tr('Failed to load project.'))
      }
    } finally {
      running = false
      if (requested && !pending()) {
        requested = false
        void refresh()
      }
    }
  }
  async function change(name: string, args: Data = {}, verify = false) {
    if (pending()) {
      throw new Error(tr('Wait for the current settings change to finish.'))
    }
    const last = data()
    if (!last) {
      throw new Error(tr('The project configuration is unavailable.'))
    }
    generation++
    pending.set(true)
    try {
      if (verify) {
        const now = await call('getRepoSnapshot')
        if (
          closed ||
          now.invalid ||
          JSON.stringify(now.config) !== JSON.stringify(last.config) ||
          JSON.stringify(now.slots) !== JSON.stringify(last.slots)
        ) {
          install(now)
          throw new Error(tr('Settings changed. Cancel and try again.'))
        }
      }
      if (closed) {
        return
      }
      install(await call(name, args))
    } finally {
      pending.set(false)
      if (requested) {
        requested = false
        void refresh()
      }
    }
  }
  const roster = editor(
    app,
    () => data()?.slots ?? [],
    async (before, slots) => {
      const view = data()
      if (!view?.override || view.invalid || view.slots !== before) {
        throw new Error(tr('Refresh this project before saving.'))
      }
      await change('saveRepoSlots', { slots, workflow: view.workflow }, true)
    }
  )
  const cancel = app.client.subscribe(
    'personal.subscribeRepoState',
    { repoPath: path },
    (message) => {
      if (closed || !record(message) || !record(message.state)) {
        return
      }
      live.set(message.state)
      void refresh()
    },
    app.fail
  )
  effect(() => {
    app.settings.value('personalAgentSlots')
    untracked(() => void refresh())
  })
  cleanup(() => {
    closed = true
    generation++
    void cancel().catch(() => {})
  })
  function reset() {
    const current = data()
    if (!current?.override || current.invalid || run()) {
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Revert to global defaults?'),
      description: `${tr('This removes the project override.')}\n${current.path}`,
      action: tr('Reset'),
      async run() {
        if (run() || JSON.stringify(data()?.config) !== JSON.stringify(current.config)) {
          throw new Error(tr('Settings changed. Cancel and try again.'))
        }
        await change('resetRepoConfig', {}, true)
      }
    })
  }
  function finish() {
    const id = run()?.runId
    if (!id || flight()) {
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Finish Dev Run'),
      description: String(id),
      action: tr('Finish'),
      danger: false,
      async run() {
        if (run()?.runId !== id || flight()) {
          throw new Error(tr('The active run changed. Try again.'))
        }
        await change('finishDevRun')
      }
    })
  }
  async function copy() {
    const text = data()?.leaderPrompt
    if (!text) {
      throw new Error(tr('Leader context is unavailable.'))
    }
    await Clipboard.writeText(text)
    app.toast(tr('Copied'))
  }
  return {
    data,
    pending,
    error,
    revision,
    run,
    flight,
    live,
    refresh,
    roster,
    copy,
    reset,
    finish,
    change,
    mode: (value: string) => app.run(change('setMode', { mode: value })),
    start: () => app.run(change('startDevRun', { runId: crypto.randomUUID() })),
    initialize: () => app.run(change('initRepoConfig', {}, true))
  }
}
