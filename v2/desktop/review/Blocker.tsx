/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { enabled, reviewFlag } from '../settings/source/control'
import { detailGenerator } from './compose'
import { View, signal, token } from 'nsh'
import { Input } from 'nsh/base'
import { hostedReviewProviderSupportsDraft } from '../../../src/shared/source-control/hosted-review/hosted-review-contracts'
import { Action, Label, Row, Geist } from '../ui/controls'
import { Field, Frame, Footer, operation } from '../ui/dialog'
import { openPage } from '../inspector/external'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { canCreate, create, type Target, type Eligibility } from './service'

export type NewReview = { target: Target; eligibility: Eligibility; refresh: () => void }

export const blocks: Record<NonNullable<Eligibility['blockedReason']>, [string, string]> = {
  dirty: ['Uncommitted changes', 'Commit your changes before creating a pull request.'],
  detached_head: ['No branch checked out', 'Switch to a local branch to continue.'],
  default_branch: ['On the default branch', 'Create a branch to open a pull request.'],
  no_upstream: [
    'No upstream configured',
    'Publish this branch to set its upstream before creating a pull request.'
  ],
  needs_push: ['Unpushed commits', 'Push your commits before creating a pull request.'],
  needs_sync: [
    'Branch needs to sync',
    'Sync this branch with its upstream before creating a pull request.'
  ],
  auth_required: [
    'Sign in required',
    'Sign in to the repository host from the terminal and refresh.'
  ],
  fork_head_unsupported: [
    'Fork branch',
    'Open the repository on its hosting service to create a pull request.'
  ],
  unsupported_provider: [
    'No supported remote',
    'Add a supported remote to this project to view pull requests.'
  ],
  existing_review: [
    'Pull request found',
    'Open the existing review or refresh to load its details.'
  ],
  base_not_on_remote: ['Base branch unavailable', 'Choose a base branch that exists on the remote.']
}

export function Blocker(props: ShellProps & NewReview) {
  const { app, eligibility: e, target: t } = props
  const createEnabled = canCreate(e)
  const [title, body] =
    (e.blockedReason && blocks[e.blockedReason]) ||
    (createEnabled
      ? [
          'No pull request',
          tr('Create a pull request from {{branch}} into {{base}}.', {
            branch: t.branch,
            base: e.defaultBaseRef || tr('the base branch')
          })
        ]
      : ['Review unavailable', 'Refresh to check for an existing review before creating one.'])
  function remote(action: 'publish' | 'push' | 'sync') {
    const label = tr(
      action === 'sync' ? 'Sync Branch' : action === 'publish' ? 'Publish Branch' : 'Push'
    )
    app.open({
      kind: 'confirm',
      title: label,
      description: `${label} · ${t.branch} (${t.head.slice(0, 8)}). ${tr(action === 'sync' ? 'Pull upstream changes, then push local commits.' : 'This will publish commits to the remote.')}`,
      action: label,
      run: async () => {
        if (
          app.catalog.activeId() !== t.id ||
          app.source.state()?.head !== t.head ||
          app.source.state()?.branch !== t.branch
        ) {
          throw new Error(tr('The selected branch changed. Refresh first.'))
        }
        await app.source.remote(action === 'sync' ? 'sync' : 'push')
        props.refresh()
      }
    })
  }
  return (
    <View style={{ padding: 16, gap: 5 }} testID="review-empty">
      <Label size={14} weight={600} lines={2}>
        {tr(title)}
      </Label>
      <Label size={12} ink="muted-foreground" lines={5}>
        {tr(body)}
      </Label>
      <View style={{ marginTop: 9 }}>
        <If when={e.review}>
          {(link) => (
            <Action label={tr('Open review')} onPress={() => app.run(openPage(link().url))} />
          )}
        </If>
        <If when={createEnabled}>
          <Action
            label={
              e.provider === 'gitlab' ? tr('Create merge request…') : tr('Create pull request…')
            }
            primary
            testID="create-review"
            onPress={() =>
              app.open({ kind: 'review', target: t, eligibility: e, refresh: props.refresh })
            }
          />
        </If>
        <If when={e.nextAction === 'commit'}>
          <Action label={tr('Source Control')} onPress={() => switchPanel(app, 'source')} />
        </If>
        <If when={e.nextAction === 'publish' || e.nextAction === 'sync' || e.nextAction === 'push'}>
          <Action
            label={
              e.nextAction === 'sync'
                ? tr('Sync Branch')
                : e.nextAction === 'publish'
                  ? tr('Publish Branch')
                  : tr('Push')
            }
            testID="review-remote"
            onPress={() =>
              remote(
                e.nextAction === 'sync' ? 'sync' : e.nextAction === 'publish' ? 'publish' : 'push'
              )
            }
          />
        </If>
      </View>
    </View>
  )
}

export function CreateReview(props: ShellProps & NewReview) {
  const { app, eligibility: e, target: t } = props
  const base = signal(e.defaultBaseRef || '')
  const title = signal(e.title || '')
  const body = signal(e.body || '')
  const draft = signal(hostedReviewProviderSupportsDraft(e.provider) && reviewFlag(app, 'draft'))
  const template = signal(reviewFlag(app, 'useTemplate'))
  const compose = detailGenerator(app, t, e, { base, title, body, draft, useTemplate: template })
  const op = operation(app)
  function submit() {
    op.run(async () => {
      const open = reviewFlag(app, 'openAfterCreate')
      const url = await create(app, t, e, {
        title: title().trim(),
        body: body(),
        base: base().trim(),
        draft: draft(),
        useTemplate: template()
      })
      props.refresh()
      if (open) {
        app.run(openPage(url))
      }
    })
  }
  return (
    <Frame
      app={app}
      title={e.provider === 'gitlab' ? tr('Create merge request') : tr('Create pull request')}
      width={570}
      error={op.error() || compose.error()}
    >
      <Label
        ink="muted-foreground"
        lines={2}
      >{`${e.provider} · ${t.branch} (${t.head.slice(0, 8)})`}</Label>
      <Field label={tr('Base branch')} value={base} testID="review-base" />
      <Field label={tr('Title')} value={title} testID="review-title" autoFocus />
      <Input
        value={body()}
        onChange={(ev) => body.set(ev.value)}
        multiline
        submitBehavior="newline"
        placeholder={tr('Description')}
        testID="review-body"
        style={{
          height: 160,
          padding: 10,
          fontSize: 13,
          fontFamily: Geist,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: token('border'),
          backgroundColor: token('background'),
          color: token('foreground'),
          placeholderColor: token('muted-foreground')
        }}
      />
      <View class="flex-row items-center justify-between">
        <Row
          testID="review-template"
          icon={template() ? 'SquareCheck' : 'Square'}
          label={tr('Use review template')}
          disabled={app.busy() || !!body().trim() || compose.pending()}
          onPress={() => template.update((v) => !v)}
        />
        <If when={enabled(app)}>
          <Action
            testID="review-generate"
            label={compose.pending() ? tr('Cancel generation') : tr('Generate details')}
            disabled={
              app.busy() || (!compose.pending() && (!base().trim() || base().trim() === t.branch))
            }
            onPress={() => (compose.pending() ? compose.cancel() : compose.start())}
          />
        </If>
      </View>
      <Footer
        app={app}
        label={draft() ? tr('Create draft') : tr('Create')}
        disabled={
          compose.pending() || !title().trim() || !base().trim() || base().trim() === t.branch
        }
        submit={submit}
      >
        <If when={hostedReviewProviderSupportsDraft(e.provider)}>
          <Row
            icon={draft() ? 'SquareCheck' : 'Square'}
            label={tr('Draft')}
            disabled={app.busy()}
            onPress={() => draft.update((v) => !v)}
          />
        </If>
      </Footer>
    </Frame>
  )
}
