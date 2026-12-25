/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { View, Scroll, Text, computed, signal, token, effect, keymap } from 'nsh'
import { Input, Button } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import { Action, Label, Icon, Tool, Geist } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import { ChangeList, Totals } from './ChangeList'
import { Branches } from './Branches'
import { Progress } from './Progress'
import { commit, gitMenu } from './actions'
import { enabled, actionMenu } from '../settings/source/control'
import { defaultAgent } from '../settings/agents'
import { graph } from './tabs'

type Picker = 'switch' | 'rebase' | null
function Composer(props: ShellProps & { menu: () => void }) {
  const { app } = props
  const git = app.source
  const focus = signal(false)
  const editing = computed(() => git.changes().length > 0)
  const title = computed(() =>
    editing()
      ? 'Commit'
      : !git.state()?.upstream
        ? 'Publish Branch'
        : git.state()?.ahead && git.state()?.behind
          ? 'Sync'
          : git.state()?.ahead
            ? 'Push'
            : git.state()?.behind
              ? 'Pull'
              : 'Fetch'
  )
  const blocked = computed(
    () =>
      !git.ready() ||
      (editing() &&
        (!git.message().trim() || git.changes().some((e) => e.conflictStatus === 'unresolved')))
  )
  function submit() {
    if (blocked()) {
      return
    }
    if (editing()) {
      commit(app)
      return
    }
    const sync = title()
    app.run(
      git.remote(
        sync === 'Pull' ? 'pull' : sync === 'Fetch' ? 'fetch' : sync === 'Sync' ? 'sync' : 'push'
      )
    )
  }
  effect(() => {
    if (focus() && !app.surface()) {
      return keymap.bind('mod+enter', submit, { when: 'always' })
    }
  })
  return (
    <View style={{ paddingHorizontal: 13, gap: 11 }}>
      <If
        when={editing()}
        else={
          <View class="justify-center" style={{ height: 101, gap: 5, paddingLeft: 3 }}>
            <Label weight={600} size={14}>
              {tr('No changes')}
            </Label>
            <Label ink="muted-foreground" size={12}>
              {git.state()?.ahead || git.state()?.behind
                ? tr('{{ahead}} ahead · {{behind}} behind', {
                    ahead: git.state()?.ahead ?? 0,
                    behind: git.state()?.behind ?? 0
                  })
                : tr('Nothing ahead of {{branch}}', { branch: git.state()?.branch || 'HEAD' })}
            </Label>
          </View>
        }
      >
        <View class="flex-row items-center justify-end" style={{ height: 16 }}>
          <Totals items={git.changes()} />
        </View>
        <View
          class="flex-row bg-background"
          style={{
            height: 56,
            paddingHorizontal: 8,
            borderColor: token(focus() ? 'subtle' : 'border'),
            borderWidth: 1,
            borderRadius: 9,
            paddingVertical: 4
          }}
        >
          <Input
            testID="commit-message"
            value={git.message()}
            placeholder={tr('Message')}
            multiline
            submitBehavior="newline"
            onChange={(e) => git.setMessage(e.value)}
            onFocus={() => focus.set(true)}
            onBlur={() => focus.set(false)}
            style={{
              fontFamily: Geist,
              fontSize: 13,
              lineHeight: 19,
              color: token('foreground'),
              placeholderColor: token('muted-foreground'),
              flex: 1,
              minWidth: 0
            }}
          />
          <If when={enabled(app)}>
            <Tool
              testID="suggest-commit"
              name="Sparkles"
              label={tr('Generate commit message with AI')}
              size={14}
              side={20}
              disabled={!git.ready()}
              onPress={() => app.run(git.suggest(defaultAgent(app)))}
            />
          </If>
        </View>
      </If>
      <View
        class="flex-row items-center bg-background"
        style={{
          height: 25,
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 8,
          overflow: 'hidden'
        }}
      >
        <Button
          testID="commit-action"
          disabled={blocked()}
          class="flex-1 flex-row items-center justify-center"
          style={{ gap: 4, height: 25, opacity: blocked() ? 0.55 : 1 }}
          hoverStyle={{ backgroundColor: token('hover') }}
          onPress={submit}
        >
          <Icon
            name={editing() ? 'Check' : title() === 'Publish Branch' ? 'Cloud' : 'RefreshCw'}
            size={13}
            ink="foreground"
          />
          <Label size={12} weight={500}>
            {tr(git.pending() || title())}
          </Label>
        </Button>
        <View style={{ width: 1, height: 24, backgroundColor: token('border') }} />
        <Tool
          name="ChevronDown"
          size={13}
          testID="git-menu"
          side={26}
          label={tr('More Git actions')}
          onPress={props.menu}
          disabled={!!git.pending()}
        />
      </View>
    </View>
  )
}

export function Source(props: ShellProps) {
  const { app } = props
  const git = app.source
  const picker = signal<Picker>(null)
  const searching = signal(false)
  const query = signal('')
  const tree = signal(false)
  const filter = signal<'All changes' | 'Staged' | 'Unstaged'>('All changes')
  const items = computed(() => {
    const result = git
      .changes()
      .filter(
        (e) =>
          (!searching() || e.path.toLowerCase().includes(query().toLowerCase())) &&
          (filter() === 'All changes' || (e.area === 'staged') === (filter() === 'Staged'))
      )
    if (tree()) {
      result.sort((a, b) =>
        a.path
          .split('/')
          .slice(0, -1)
          .join('/')
          .localeCompare(b.path.split('/').slice(0, -1).join('/'))
      )
    }
    return result
  })
  const conflicts = computed(() => items().filter((e) => e.conflictStatus === 'unresolved'))
  const uncommitted = computed(() =>
    items().filter((e) => e.area !== 'staged' && e.conflictStatus !== 'unresolved')
  )
  const staged = computed(() => items().filter((e) => e.area === 'staged'))
  const stagedFirst = computed(
    () => app.settings.text('sourceControlGroupOrder') === 'staged-first'
  )
  const operationName = computed(() => git.state()?.operation ?? 'unknown')
  function show(next: Picker) {
    picker.set(picker() === next ? null : next)
  }
  function menu() {
    const entries: MenuItem[] = [
      ...gitMenu(app),
      { type: 'separator' },
      { label: tr('Switch branch…'), onSelect: () => show('switch') },
      { label: tr('Rebase onto…'), onSelect: () => show('rebase') }
    ]
    app.run(Menu.popup(entries))
  }
  effect(() => {
    git.current()
    query.set('')
    picker.set(null)
    filter.set('All changes')
  })
  return (
    <View class="flex-1 min-h-0" testID="source-control">
      <If when={operationName() === 'unknown'}>
        <View class="flex-row items-center" style={{ paddingHorizontal: 12, height: 39 }}>
          <Button
            testID="branch"
            class="flex-row items-center"
            style={{ height: 24, borderRadius: 6, paddingHorizontal: 2, gap: 4, maxWidth: '82%' }}
            hoverStyle={{ backgroundColor: token('hover') }}
            onPress={() => show('switch')}
          >
            <Icon name="GitBranch" size={12} ink="foreground" />
            <Text
              style={{
                fontSize: 12,
                fontFamily: 'monospace',
                color: token('foreground'),
                numberOfLines: 1,
                flexShrink: 1
              }}
            >
              {git.state()?.branch ||
                git.state()?.head.slice(0, 7) ||
                app.catalog.active()?.branch ||
                'HEAD'}
            </Text>
            <Icon name="ChevronDown" size={11} />
          </Button>
          <View class="flex-1" />
          <Tool
            name="GitFork"
            testID="git-graph"
            size={13}
            side={20}
            label={tr('Git Graph')}
            onPress={() => app.run(graph(app))}
          />
        </View>
      </If>
      <If when={git.error()}>
        <View class="flex-row items-center gap-2" style={{ padding: 10 }}>
          <Label size={12} lines={4} grow ink="destructive">
            {git.error()}
          </Label>
          <Action label={tr('Retry')} onPress={git.refresh} />
        </View>
      </If>
      <If when={git.state()}>
        <If when={enabled(app) && git.failure()}>
          <Action
            label={git.failure() === 'commit' ? tr('Fix failed commit…') : tr('Fix failed push…')}
            testID="git-recovery"
            onPress={() => {
              const commit = git.failure() === 'commit'
              app.run(
                Menu.popup(
                  actionMenu(
                    app,
                    commit ? 'fixCommitFailure' : 'fixPushFailure',
                    commit
                      ? 'Diagnose the failed Git commit and propose a fix.'
                      : 'Diagnose the failed Git push and propose a fix.'
                  )
                )
              )
            }}
          />
        </If>
        <If when={operationName() !== 'unknown'} else={<Composer app={app} menu={menu} />}>
          <Progress app={app} />
        </If>
        <View
          class="flex-row items-center"
          style={{ paddingHorizontal: 13, marginTop: 9, height: 31 }}
        >
          <Button
            class="flex-row items-center"
            style={{ gap: 3, height: 25 }}
            onPress={() =>
              app.run(
                Menu.popup(
                  (['All changes', 'Staged', 'Unstaged'] as const).map((label) => ({
                    label: tr(label),
                    checked: filter() === label,
                    onSelect: () => filter.set(label)
                  }))
                )
              )
            }
          >
            <Label size={13} weight={500}>
              {tr(filter())}
            </Label>
            <Icon name="ChevronDown" size={11} />
          </Button>
          <View style={{ paddingLeft: 6 }}>
            <Label size={11} ink="muted-foreground">
              {String(items().length)}
            </Label>
          </View>
          <View class="flex-1" />
          <Tool
            name="Search"
            size={13}
            side={21}
            label={tr('Filter files')}
            active={searching()}
            onPress={() => searching.update((value) => !value)}
          />
          <Tool
            name={tree() ? 'List' : 'ListTree'}
            size={14}
            side={21}
            label={tr('Toggle tree')}
            active={tree()}
            onPress={() => tree.update((value) => !value)}
          />
          <Tool
            name="Ellipsis"
            testID="git-more"
            label={tr('Source Control actions')}
            size={14}
            side={21}
            onPress={menu}
          />
        </View>
        <If when={searching()}>
          <Input
            testID="git-query"
            autoFocus
            value={query()}
            onChange={(e) => query.set(e.value)}
            placeholder={tr('Filter files')}
            style={{
              marginHorizontal: 13,
              height: 27,
              paddingHorizontal: 6,
              borderRadius: 6,
              color: token('foreground'),
              backgroundColor: token('muted'),
              fontSize: 12,
              fontFamily: Geist
            }}
          />
        </If>
        <Scroll class="flex-1" style={{ paddingHorizontal: 6 }}>
          <ChangeList
            conflicts
            app={app}
            title={tr('CONFLICTS')}
            items={conflicts()}
            tree={tree()}
          />
          <If when={stagedFirst()}>
            <ChangeList staged app={app} title={tr('STAGED')} items={staged()} tree={tree()} />
          </If>
          <ChangeList app={app} title={tr('CHANGES')} items={uncommitted()} tree={tree()} />
          <If when={!stagedFirst()}>
            <ChangeList staged app={app} title={tr('STAGED')} items={staged()} tree={tree()} />
          </If>
        </Scroll>
      </If>
      <If when={picker()}>
        <Branches app={app} rebase={picker() === 'rebase'} close={() => picker.set(null)} />
      </If>
    </View>
  )
}
