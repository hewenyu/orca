import { tr } from '../i18n/language'
import { signal, untracked, cleanup, batch, type Signal } from 'nsh'
import type { Desktop } from '../shell/desktop'
import { errorText, record } from '../shell/catalog'
import { enabled, override, reviewFlag } from '../settings/source/control'
import { defaultAgent } from '../settings/agents'
import { assertCurrent, type Eligibility, type Target } from './service'

type Draft = {
  base: Signal<string>
  title: Signal<string>
  body: Signal<string>
  draft: Signal<boolean>
  useTemplate: Signal<boolean>
}
export function detailGenerator(app: Desktop, t: Target, e: Eligibility, form: Draft) {
  const pending = signal(false)
  const error = signal('')
  const worktree = `id:${t.id}`
  const snapshot = () => ({
    title: form.title(),
    body: form.body(),
    base: form.base().trim(),
    draft: form.draft(),
    useTemplate: form.useTemplate()
  })
  let active: AbortController | undefined
  let sent = false
  function cancel() {
    if (!active) {
      return
    }
    active.abort()
    active = undefined
    pending.set(false)
    if (sent) {
      sent = false
      app.run(app.client.call('git.cancelGeneratePullRequestFields', { worktree }))
    }
  }
  cleanup(cancel)
  async function start() {
    if (active || !enabled(app)) {
      return
    }
    const before = snapshot()
    if (!before.base || before.base === t.branch) {
      return
    }
    const controller = new AbortController()
    active = controller
    pending.set(true)
    error.set('')
    try {
      await assertCurrent(app, t)
      if (active !== controller) {
        return
      }
      sent = true
      const reply = await app.client.call(
        'git.generatePullRequestFields',
        {
          worktree,
          provider: e.provider,
          defaultTuiAgent: defaultAgent(app) ?? null,
          ...before
        },
        180000,
        controller.signal
      )
      if (active !== controller) {
        return
      }
      sent = false
      if (!record(reply) || reply.success !== true || !record(reply.fields)) {
        throw new Error(
          record(reply) && typeof reply.error === 'string'
            ? reply.error
            : tr('Could not generate details.')
        )
      }
      const { title, body } = reply.fields
      if (typeof title !== 'string' || !title.trim() || typeof body !== 'string') {
        throw new Error(tr('Invalid review details.'))
      }
      await assertCurrent(app, t)
      if (active !== controller) {
        return
      }
      if (JSON.stringify(before) !== JSON.stringify(snapshot())) {
        throw new Error(tr('Your edits were kept. Generate again with the updated draft.'))
      }
      // A suggestion may update the prose but must never redirect the review or publish a draft.
      batch(() => {
        form.title.set(title)
        form.body.set(body)
      })
    } catch (reason) {
      if (active === controller) {
        error.set(errorText(reason))
      }
    } finally {
      if (active === controller) {
        active = undefined
        sent = false
        pending.set(false)
      }
    }
  }
  untracked(() => {
    const local = override(app)
    // Project command overrides always need a deliberate click.
    if (
      reviewFlag(app, 'generateDetailsOnOpen') &&
      !local?.customAgentCommand &&
      !(record(local?.actionOverrides) && local.actionOverrides.pullRequest)
    ) {
      void start()
    }
  })
  return { start, cancel, error, pending }
}
