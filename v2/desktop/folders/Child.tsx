/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { age, tr } from '../i18n/language'
import { computed, effect, signal, untracked, View, token, type Accessor } from 'nsh'
import { Button } from 'nsh/base'
import {
  canStageStatusEntry,
  canUnstageStatusEntry
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import { Badge } from '../workspaces/Sidebar'
import { errorText, label, type Workspace } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { createGit, type Change } from '../git/service'
import { diff } from '../git/tabs'
import { checks, readReview, target, type Source, type Check } from '../review/service'
import { resultMark } from '../review/Runs'
import { blocks } from '../review/Blocker'
import { Icon, Label, Row, Tool } from '../ui/controls'
import { openPage } from '../inspector/external'

type Props = ShellProps & { tree: Workspace; refresh: Accessor<number>; review: boolean }
function Detail(props: Props) {
  const { app } = props
  const version = signal(0)
  const repo = () => props.tree
  const id = repo().id
  const instance = repo().instanceId
  const parent = app.catalog.activeId()
  const active = () =>
    app.catalog.activeId() === parent &&
    app.catalog.attached().some(({ tree }) => tree.id === id && tree.instanceId === instance)
  const source = createGit(app.client, repo, active, version, app.documents, app.toast)
  const verifying = signal(false)
  async function update(change: Change) {
    if (verifying()) {
      return
    }
    verifying.set(true)
    try {
      await app.catalog.refresh()
      if (!active()) {
        throw new Error(tr('This worktree is no longer attached to this workspace.'))
      }
      await source.update(change.area === 'staged' ? 'unstage' : 'stage', [change], id)
    } finally {
      verifying.set(false)
    }
  }
  const hosted = signal<Source>()
  const runs = signal<Check[]>([])
  const failure = signal('')
  const pending = signal(false)
  effect(() => {
    props.refresh()
    untracked(() => source.refresh())
  })
  effect(() => {
    const state = source.state()
    if (!props.review || !state || !active()) {
      pending.set(false)
      failure.set('')
      runs.set([])
      hosted.set(undefined)
      return
    }
    const controller = new AbortController()
    const t = target(repo(), state)
    const cancel = controller.signal
    const manual = props.refresh() > 0
    hosted.set(undefined)
    failure.set('')
    runs.set([])
    pending.set(true)
    async function load() {
      try {
        const result = await readReview(app, t, manual, cancel, false)
        if (cancel.aborted) {
          return
        }
        hosted.set(result)
        if (result.review?.provider === 'github' && result.review.headSha) {
          const list = await checks(app, t, result.review, manual, cancel)
          if (!cancel.aborted) {
            runs.set(list)
          }
        }
      } catch (error) {
        if (!cancel.aborted) {
          failure.set(errorText(error))
        }
      } finally {
        if (!cancel.aborted) {
          pending.set(false)
        }
      }
    }
    void load()
    return () => controller.abort()
  })
  return (
    <View style={{ paddingLeft: 14, paddingRight: 9, paddingVertical: 8, gap: 5 }}>
      <If when={source.error() || failure()}>
        <Label ink="destructive" lines={4} size={12}>
          {source.error() || failure()}
        </Label>
      </If>
      <If when={!source.error() && (!source.state() || pending())}>
        <Label ink="muted-foreground" size={12}>
          {tr('Loading…')}
        </Label>
      </If>
      <If
        when={props.review}
        else={
          <View>
            <If when={source.ready() && !source.changes().length}>
              <Label size={12} ink="muted-foreground">
                {tr('No changes')}
              </Label>
            </If>
            <Each of={source.changes()}>
              {(item) => (
                <View class="flex-row items-center">
                  <View class="flex-1">
                    <Row
                      icon="FileDiff"
                      label={item().path}
                      shortcut={item().area === 'staged' ? 'Staged' : undefined}
                      onPress={() => {
                        const change = item()
                        if (!active()) {
                          return
                        }
                        app.select(id)
                        if (app.catalog.activeId() === id) {
                          app.run(diff(app, [change]))
                        }
                      }}
                    />
                  </View>
                  <If when={canStageStatusEntry(item()) || canUnstageStatusEntry(item())}>
                    <Tool
                      testID={`folder-${item().area}-${item().path}`}
                      label={item().area === 'staged' ? tr('Unstage') : tr('Stage')}
                      name={item().area === 'staged' ? 'Undo2' : 'Plus'}
                      disabled={!source.ready() || verifying()}
                      onPress={() => app.run(update(item()))}
                    />
                  </If>
                </View>
              )}
            </Each>
          </View>
        }
      >
        <If when={hosted()?.eligibility}>
          {(e) => (
            <Label size={12} ink="muted-foreground">
              {tr((e().blockedReason && blocks[e().blockedReason!]?.[0]) || 'No pull request')}
            </Label>
          )}
        </If>
        <If when={hosted()?.review}>
          {(review) => (
            <View style={{ gap: 4 }}>
              <Row
                icon="GitPullRequest"
                label={`#${review().number} · ${review().title}`}
                shortcut={review().state}
                onPress={() => app.run(openPage(review().url))}
              />
              <If when={review().headSha && review().headSha !== source.state()?.head}>
                <Label size={12} ink="notice" lines={2}>
                  {tr('The local branch and the review point to different commits.')}
                </Label>
              </If>
              <If when={!runs().length && !pending()}>
                <Label size={12} ink="muted-foreground">
                  {tr(review().status || 'No checks reported')}
                </Label>
              </If>
              <Each of={runs()}>
                {(check) => (
                  <View class="flex-row items-center" style={{ gap: 6, minHeight: 24 }}>
                    <Icon size={13} {...resultMark(check().conclusion || check().status)} />
                    <Label size={12} grow>
                      {check().name}
                    </Label>
                    <Label size={11} ink="muted-foreground">
                      {check().conclusion || check().status}
                    </Label>
                  </View>
                )}
              </Each>
            </View>
          )}
        </If>
      </If>
    </View>
  )
}
export function Child(props: Props & { depth: number; plain: boolean }) {
  const { app } = props
  const expand = signal(false)
  const project = computed(() => app.catalog.projects().find((p) => p.id === props.tree.repoId))
  function show() {
    const id = props.tree.id
    const panel = props.plain ? 'files' : props.review ? 'checks' : 'source'
    app.select(id)
    if (app.catalog.activeId() === id) {
      switchPanel(app, panel)
    }
  }
  const source = () => !props.plain && !props.review
  const branch = () => props.tree.branch.replace(/^refs\/heads\//, '')
  return (
    <View
      style={{
        marginHorizontal: source() ? 8 : 0,
        marginTop: source() || props.plain ? 8 : 0,
        borderWidth: source() ? 1 : 0,
        borderRadius: source() ? 12 : 0,
        borderBottomWidth: props.plain ? 0 : 1,
        borderColor: token('border'),
        paddingLeft: Math.min(5, props.depth) * 10
      }}
    >
      <View
        class="flex-row items-center"
        style={{
          position: 'sticky',
          top: 0,
          backgroundColor: token('background'),
          borderRadius: source() ? 11 : 0,
          paddingHorizontal: props.plain || props.review ? 18 : 9,
          gap: 6
        }}
      >
        <Button
          class="flex-1 flex-row items-center"
          style={{ gap: 7, minHeight: props.plain ? 38 : source() ? 52 : 68 }}
          onPress={() => (props.plain ? show() : expand.update((b) => !b))}
          testID={`attached-${label(props.tree)}`}
        >
          <If
            when={props.plain ? project() : undefined}
            else={<Icon name={props.review ? 'GitPullRequest' : 'FolderGit2'} size={14} />}
          >
            {(value) => <Badge project={value()} />}
          </If>
          <View class="flex-1" style={{ gap: 3 }}>
            <View class="flex-row items-center" style={{ gap: 6 }}>
              <If when={source()}>
                <Label size={12} weight={600}>
                  {project()?.displayName || ''}
                </Label>
              </If>
              <Label
                weight={props.review ? 500 : 400}
                size={source() ? 12 : 13}
                ink={props.review ? 'foreground' : 'muted-foreground'}
              >
                {label(props.tree)}
              </Label>
              <If when={source()}>
                <Icon size={11} name={expand() ? 'ChevronDown' : 'ChevronRight'} />
              </If>
            </View>
            <If when={!props.plain}>
              <View class="flex-row items-center" style={{ gap: 5 }}>
                <Icon name="GitBranch" size={13} />
                <Label
                  ink={props.review ? 'foreground' : 'muted-foreground'}
                  mono
                  size={props.review ? 12 : 11}
                >
                  {branch()}
                </Label>
              </View>
            </If>
            <If when={props.review}>
              <Label ink="muted-foreground" size={11}>
                {project()?.displayName || ''}
              </Label>
            </If>
          </View>
          <If when={props.plain}>
            <Icon name="Moon" size={12} ink="subtle" />
            <Label ink="subtle" size={10}>
              {age(props.tree.lastActivityAt, app.clock())}
            </Label>
          </If>
        </Button>
        <If when={!props.plain}>
          <Tool
            testID={`open-child-${label(props.tree)}`}
            label={tr('Open workspace')}
            name={props.review ? 'ChevronRight' : 'ArrowUpRight'}
            size={13}
            onPress={show}
          />
        </If>
      </View>
      <If when={expand() && !props.plain}>
        <Detail app={app} tree={props.tree} review={props.review} refresh={props.refresh} />
      </If>
    </View>
  )
}
