/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Scroll, computed, signal, token, effect } from 'nsh'
import { Button } from 'nsh/base'
import { Label, Icon, Tool, type Glyph, type Ink } from '../ui/controls'
import type { Desktop, ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { openPage } from '../inspector/external'
import { openGitView } from '../git/tabs'
import { reviewMenu, commentMenu } from './actions'
import { checks, comments, type Target, type Check, type Comment, type Review } from './service'

export function resultMark(name: string | null | undefined): { name: Glyph; ink: Ink } {
  switch (name ?? '') {
    case 'success':
      return { name: 'CircleCheck', ink: 'positive' }
    case 'failure':
    case 'timed_out':
    case 'action_required':
      return { name: 'CircleX', ink: 'destructive' }
    case 'in_progress':
    case 'queued':
    case 'pending':
      return { name: 'Clock', ink: 'notice' }
    default:
      return { name: 'CircleDashed', ink: 'muted-foreground' }
  }
}
function runStatus(value: string) {
  switch (value) {
    case 'success':
      return tr('Passed')
    case 'failure':
      return tr('Failed')
    case 'requested':
      return tr('Pending')
    default:
      return tr((value.slice(0, 1).toUpperCase() + value.slice(1)).replaceAll('_', ' '))
  }
}
type Props = ShellProps & { target: Target }
function CommentRow(props: ShellProps & { review: Review; comment: Comment; index: number }) {
  const { app } = props
  const expanded = signal(false)
  return (
    <View style={{ padding: 11, gap: 4, borderBottomWidth: 1, borderColor: token('border') }}>
      <View class="flex-row items-center" style={{ gap: 5 }}>
        <Icon name="User" size={12} />
        <Label size={12} weight={600} grow>
          {props.comment.author}
        </Label>
        <Label size={11} ink="muted-foreground">
          {props.comment.createdAt?.slice(0, 10)}
        </Label>
        <Tool
          name="Ellipsis"
          label={tr('Comment actions')}
          side={22}
          onPress={() => app.run(commentMenu(app, props.review, props.comment))}
        />
      </View>
      <If when={props.comment.path}>
        <Label size={11} lines={2} mono ink="muted-foreground">
          {[props.comment.path, props.comment.line].filter(Boolean).join(':')}
        </Label>
      </If>
      <Button onPress={() => expanded.update((v) => !v)} testID={`review-comment-${props.index}`}>
        <Label size={12} lines={expanded() ? 0 : 5}>
          {props.comment.body}
        </Label>
      </Button>
    </View>
  )
}

export function Runs(props: Props & { review: Review; refresh: () => void; manual: boolean }) {
  const { app, target: t, review: r } = props
  const runs = signal<Check[]>([])
  const messages = signal<Comment[]>([])
  const runCount = signal<number>()
  const commentCount = signal<number>()
  const selecting = signal<'checks' | 'comments'>('checks')
  const loading = signal(true)
  const failure = signal('')
  const failedOnly = signal(false)
  const selected = computed(() =>
    runs().filter((item) => !failedOnly() || resultMark(item.conclusion).ink === 'destructive')
  )
  const errors = computed(
    () => runs().filter((item) => resultMark(item.conclusion).ink === 'destructive').length
  )
  const summary = r.checksSummary
  const github = r.provider === 'github'
  effect(() => {
    const section = selecting()
    if (!github) {
      return
    }
    const controller = new AbortController()
    const signal = controller.signal
    loading.set(true)
    failure.set('')
    const work =
      section === 'checks'
        ? checks(app, t, r, props.manual, signal).then((data) => {
            if (!signal.aborted) {
              runs.set(data)
              runCount.set(data.length)
            }
          })
        : comments(app, t, r, props.manual, signal).then((data) => {
            if (!signal.aborted) {
              messages.set(data)
              commentCount.set(data.length)
            }
          })
    void work
      .catch((error) => {
        if (!signal.aborted) {
          failure.set(errorText(error))
        }
      })
      .finally(() => {
        if (!signal.aborted) {
          loading.set(false)
        }
      })
    return () => controller.abort()
  })
  return (
    <View class="flex-1 min-h-0" testID="review">
      <View style={{ paddingHorizontal: 12, paddingTop: 11, paddingBottom: 9, gap: 5 }}>
        <View class="flex-row items-center" style={{ gap: 5 }}>
          <Icon name="GitPullRequest" size={14} ink="foreground" />
          <Label
            weight={600}
            grow
          >{`${r.provider === 'gitlab' ? '!' : '#'}${r.number} · ${r.state}`}</Label>
          <Tool
            name="Globe"
            label={tr('Open review in browser')}
            testID="review-browser"
            side={23}
            size={13}
            onPress={() => app.run(openPage(r.url))}
          />
          <Tool
            name="RefreshCw"
            label={tr('Refresh')}
            testID="refresh-review"
            side={23}
            size={13}
            onPress={props.refresh}
          />
          <Tool
            name="Ellipsis"
            label={tr('Review actions')}
            testID="review-actions"
            side={23}
            onPress={() => app.run(reviewMenu(app, t, r, props.refresh))}
          />
        </View>
        <Label size={14} weight={600} lines={3}>
          {r.title}
        </Label>
        <Label size={11} ink="muted-foreground" lines={2}>
          {[
            r.baseRefName ? `${t.branch} → ${r.baseRefName}` : t.branch,
            r.headSha?.slice(0, 8),
            r.reviewDecision?.replaceAll('_', ' ').toLowerCase()
          ]
            .filter(Boolean)
            .join(' · ')}
        </Label>
        <If when={r.headSha && t.head && r.headSha !== t.head}>
          <Label size={11} ink="notice" lines={2}>
            {tr('The local branch and the review point to different commits.')}
          </Label>
        </If>
        <If when={r.mergeable === 'CONFLICTING'}>
          <Label size={12} ink="destructive">
            {tr('Merge conflicts')}
          </Label>
        </If>
        <If when={summary?.total}>
          <View class="flex-row items-center" style={{ gap: 6 }}>
            <Icon name={resultMark(r.status).name} ink={resultMark(r.status).ink} size={13} />
            <Label size={12} lines={2} ink="muted-foreground">
              {[
                tr('{{passed}}/{{total}} passed', {
                  passed: summary?.passed ?? 0,
                  total: summary?.total ?? 0
                }),
                summary?.failed ? tr('{{count}} failed', { count: summary.failed }) : '',
                summary?.pending ? tr('{{count}} pending', { count: summary.pending }) : '',
                summary?.neutral ? tr('{{count}} neutral', { count: summary.neutral }) : ''
              ]
                .filter(Boolean)
                .join(' · ')}
            </Label>
          </View>
        </If>
      </View>
      <If when={github}>
        <View
          class="flex-row items-center"
          style={{
            paddingHorizontal: 10,
            gap: 6,
            borderBottomWidth: 1,
            borderColor: token('border'),
            height: 37
          }}
        >
          <Each of={['checks', 'comments'] as const}>
            {(mode) => (
              <Button
                class="flex-row items-center gap-1"
                testID={`review-${mode()}`}
                onPress={() => selecting.set(mode())}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: mode() === selecting() ? token('pill') : 'transparent'
                }}
              >
                <Label
                  size={12}
                  weight={500}
                  ink={mode() === selecting() ? 'foreground' : 'muted-foreground'}
                >
                  {mode() === 'checks' ? tr('Checks') : tr('Comments')}
                </Label>
                <If when={(mode() === 'checks' ? runCount() : commentCount()) !== undefined}>
                  <View class="bg-muted" style={{ borderRadius: 8, paddingHorizontal: 5 }}>
                    <Label size={11} weight={500}>
                      {mode() === 'checks' ? runCount() : commentCount()}
                    </Label>
                  </View>
                </If>
              </Button>
            )}
          </Each>
          <View class="flex-1" />
          <If when={selecting() === 'checks' && errors()}>
            <Tool
              name="Funnel"
              label={tr('Failed checks only')}
              testID="failed-only"
              active={failedOnly()}
              side={24}
              onPress={() => failedOnly.update((v) => !v)}
            />
          </If>
        </View>
        <Scroll class="flex-1">
          <If
            when={
              failure() ||
              loading() ||
              !(selecting() === 'checks' ? runs().length : messages().length)
            }
          >
            <View style={{ padding: 16 }}>
              <Label lines={6} size={12} ink={failure() ? 'destructive' : 'muted-foreground'}>
                {failure() ||
                  tr(
                    loading()
                      ? 'Loading…'
                      : selecting() === 'checks'
                        ? 'No checks reported for this commit'
                        : 'No review comments'
                  )}
              </Label>
            </View>
          </If>
          <If when={!failure() && !loading() && selecting() === 'checks'}>
            <Each of={selected()}>
              {(run, i) => (
                <Button
                  class="flex-row items-center"
                  style={{ paddingHorizontal: 12, paddingVertical: 7, gap: 7 }}
                  testID={`check-${i()}`}
                  hoverStyle={{ backgroundColor: token('hover') }}
                  onPress={() => app.run(details(app, t, r, run()))}
                >
                  <Icon
                    name={resultMark(run().conclusion || run().status).name}
                    ink={resultMark(run().conclusion || run().status).ink}
                    size={14}
                  />
                  <View class="flex-1 min-w-0">
                    <Label size={12} weight={500} lines={2}>
                      {run().name}
                    </Label>
                    <Label size={11} ink="muted-foreground">
                      {(run().notLatestCommitSha ? `${tr('Earlier commit')} · ` : '') +
                        runStatus(run().conclusion || run().status)}
                    </Label>
                  </View>
                  <Icon name="ChevronRight" size={12} />
                </Button>
              )}
            </Each>
          </If>
          <If when={!failure() && !loading() && selecting() === 'comments'}>
            <Each of={messages()}>
              {(message, index) => (
                <CommentRow app={app} review={r} comment={message()} index={index()} />
              )}
            </Each>
          </If>
        </Scroll>
      </If>
    </View>
  )
}

export function details(app: Desktop, t: Target, review: Review, check: Check) {
  const contextKey = JSON.stringify([
    review.url,
    review.headSha,
    check.observedHeadSha,
    check.checkRunId,
    check.workflowRunId,
    check.name,
    check.url
  ])
  return openGitView(app, t.id, check.name.replace(/[\\/\p{Cc}]/gu, ' '), contextKey, {
    mode: 'check-details',
    checkRunDetails: {
      contextKey,
      check,
      details: null,
      loading: false,
      error: null,
      githubRepository: review.githubRepository
    }
  })
}
