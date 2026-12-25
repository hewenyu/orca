/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Image, Scroll, signal, computed, token } from 'nsh'
import { Button, Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import type { GitHistoryItemRef } from '../../../src/shared/git/history/git-history-types'
import type { ShellProps } from '../shell/desktop'
import { records } from '../shell/catalog'
import { Action, Label, Tool, Geist } from '../ui/controls'
import { surfaceScheme, readable, tint } from '../ui/surfaces'
import { laneImage, timeline } from './history'
import { CommitDetails, commitDate } from './CommitDetails'
function Reference(props: { value: GitHistoryItemRef }) {
  const ink = () => {
    const ref = props.value
    if (ref.category === 'tags' || ref.id.startsWith('refs/tags/')) {
      return token('git-graph-base-ref')
    }
    if (ref.category === 'remote branches' || ref.id.startsWith('refs/remotes/')) {
      return token('git-graph-remote-ref')
    }
    return token(ref.color === 'git-graph-base-ref' ? 'git-graph-base-ref' : 'git-graph-ref')
  }
  const fill = () => tint(ink(), token('background'), 13)
  return (
    <View
      class="justify-center"
      style={{
        height: 18,
        borderRadius: 9,
        paddingHorizontal: 6,
        backgroundColor: fill(),
        borderWidth: 1,
        borderColor: tint(ink(), token('background'), 34)
      }}
    >
      <Label color={readable(ink(), fill())} size={11} weight={500}>
        {props.value.name}
      </Label>
    </View>
  )
}
export function Graph(props: ShellProps & { group: string; tabId: string }) {
  const { app } = props
  const git = app.source
  const log = timeline(git)
  const width = signal(780)
  const query = signal('')
  const small = computed(() => width() < 680)
  const narrow = computed(() => width() < 930)
  const details = signal(true)
  const label = signal('All branches')
  const rows = computed(() =>
    log
      .rows()
      .filter(({ historyItem: i }) =>
        [i.id, i.author, i.message, i.authorEmail, i.references?.map((r) => r.name).join(' ')]
          .join(' ')
          .toLowerCase()
          .includes(query().trim().toLowerCase())
      )
      .map((vm) => ({ item: vm.historyItem, image: laneImage(vm, surfaceScheme() === 'dark') }))
  )
  async function choose() {
    const tree = git.current()
    if (!tree) {
      return
    }
    const refs = records(await git.read(tree, 'refs')).filter(
      (ref): ref is Record<string, unknown> & GitHistoryItemRef =>
        typeof ref.id === 'string' && typeof ref.name === 'string' && ref.id.startsWith('refs/')
    )
    if (tree !== git.current()) {
      return
    }
    await Menu.popup(
      [{ name: 'All branches', id: 'all' }, { name: 'Current branch', id: 'head' }, ...refs].map(
        (ref) => ({
          label: ref.id.startsWith('refs/') ? ref.name : tr(ref.name),
          checked: log.filter() === ref.id,
          onSelect: () => {
            label.set(ref.name)
            log.filter.set(ref.id)
          }
        })
      )
    )
  }
  return (
    <View
      class="flex-1 min-h-0 bg-background"
      testID="git-history"
      onLayout={(e) => width.set(e.bounds.size.width)}
      onPressDown={() => app.dock.focus(props.group, props.tabId)}
    >
      <View
        class="flex-row items-center"
        style={{
          height: 45,
          paddingHorizontal: 12,
          gap: 8,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <View style={{ maxWidth: '42%' }}>
          <Action
            testID="history-filter"
            label={log.filter().startsWith('refs/') ? label() : tr(label())}
            onPress={() => app.run(choose())}
          />
        </View>
        <View class="flex-1" />
        <Input
          testID="history-query"
          placeholder={tr('Filter loaded commits')}
          value={query()}
          onChange={(e) => query.set(e.value)}
          style={{
            height: 28,
            width: Math.min(168, width() * 0.3),
            fontFamily: Geist,
            fontSize: 12,
            placeholderColor: token('subtle'),
            color: token('foreground')
          }}
        />
        <Tool
          name="RefreshCw"
          testID="history-refresh"
          label={tr('Refresh history')}
          onPress={log.refresh}
        />
        <Tool
          name="PanelRight"
          label={tr('Commit details')}
          testID="history-details"
          active={details()}
          onPress={() => details.update((v) => !v)}
        />
      </View>
      <View class="flex-1 min-h-0" style={{ flexDirection: small() ? 'column' : 'row' }}>
        <View class="flex-1 min-h-0 min-w-0">
          <View
            class="flex-row items-center"
            style={{
              height: 28,
              paddingHorizontal: 12,
              borderBottomWidth: 1,
              borderColor: token('border')
            }}
          >
            <View style={{ width: narrow() ? 104 : 184 }}>
              <Label size={11} ink="muted-foreground">
                {tr('Branch / Tag')}
              </Label>
            </View>
            <View style={{ width: narrow() ? 64 : 132 }}>
              <Label size={11} ink="muted-foreground">
                {tr('Graph')}
              </Label>
            </View>
            <Label size={11} grow ink="muted-foreground">
              {tr('Message')}
            </Label>
            <If when={!narrow()}>
              <View style={{ width: 104 }}>
                <Label size={11} ink="muted-foreground">
                  {tr('Author')}
                </Label>
              </View>
            </If>
            <If when={width() > 1140}>
              <View style={{ width: 146 }}>
                <Label size={11} ink="muted-foreground">
                  {tr('Date')}
                </Label>
              </View>
            </If>
          </View>
          <Scroll class="flex-1">
            <Each of={rows()} key={(row) => row.item.id}>
              {(row, index) => (
                <Button
                  testID={`history-row-${index()}`}
                  class="flex-row items-center"
                  style={{
                    height: 24,
                    paddingHorizontal: 12,
                    backgroundColor: token(
                      log.selected()?.id === row().item.id ? 'selected' : 'background'
                    )
                  }}
                  hoverStyle={{ backgroundColor: token('hover') }}
                  onPress={() => {
                    log.active.set(row().item.id)
                    details.set(true)
                  }}
                >
                  <View class="flex-row" style={{ width: narrow() ? 104 : 184, paddingRight: 6 }}>
                    <If when={row().item.references?.length}>
                      <Scroll
                        horizontal
                        scrollbar={false}
                        class="flex-1"
                        contentStyle={{ gap: 4, flexDirection: 'row', alignItems: 'center' }}
                      >
                        <Each of={row().item.references ?? []}>
                          {(ref) => <Reference value={ref()} />}
                        </Each>
                      </Scroll>
                    </If>
                  </View>
                  <View style={{ width: narrow() ? 64 : 132, overflow: 'hidden' }}>
                    <Image src={row().image.src} style={{ width: row().image.width, height: 24 }} />
                  </View>
                  <Label size={12} grow>
                    {row().item.subject}
                  </Label>
                  <If when={!narrow()}>
                    <View style={{ width: 104 }}>
                      <Label size={12} ink="muted-foreground">
                        {row().item.author}
                      </Label>
                    </View>
                  </If>
                  <If when={width() > 1140}>
                    <View style={{ width: 146 }}>
                      <Label size={12} ink="muted-foreground">
                        {commitDate(row().item)}
                      </Label>
                    </View>
                  </If>
                </Button>
              )}
            </Each>
            <If when={log.error() || log.loading() || !rows().length}>
              <View style={{ padding: 16 }}>
                <Label lines={4} size={12} ink={log.error() ? 'destructive' : 'muted-foreground'}>
                  {log.error() || tr(log.loading() ? 'Loading history…' : 'No commits found')}
                </Label>
              </View>
            </If>
            <If when={log.data()?.hasMore && !log.loading()}>
              <Action label={tr('Load older commits')} testID="history-more" onPress={log.more} />
            </If>
          </Scroll>
        </View>
        <If when={details() ? log.selected() : undefined}>
          {(item) => (
            <View
              style={{
                width: small() ? '100%' : Math.min(326, width() * 0.39),
                height: small() ? '52%' : '100%',
                borderLeftWidth: 1,
                borderTopWidth: small() ? 1 : 0,
                borderColor: token('border')
              }}
            >
              <CommitDetails app={app} item={item()} />
            </View>
          )}
        </If>
      </View>
    </View>
  )
}
