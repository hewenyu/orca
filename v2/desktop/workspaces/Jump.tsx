/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { age, tr } from '../i18n/language'
import {
  View,
  Scroll,
  cleanup,
  computed,
  keymap,
  platform,
  signal,
  token,
  windowSize,
  type ScrollRef
} from 'nsh'
import { Button, Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { Geist, Icon, Label } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import { destinations, type Destination, type Scope } from './jump-results'

const scopes: Scope[] = ['All', 'Chats & Terminals', 'Workspaces', 'Actions']
const hints = [
  ['Enter', 'Open'],
  ['Esc', 'Close'],
  ['↑↓', 'Move'],
  ['Tab', 'Filter']
]
function Key(props: { text: string }) {
  return (
    <View
      class="items-center justify-center"
      style={{
        height: 17,
        paddingHorizontal: 4,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: token('border'),
        backgroundColor: token('panel')
      }}
    >
      <Label size={10}>{props.text}</Label>
    </View>
  )
}

function Result(props: { item: Destination; index: number; active: boolean; now: number }) {
  const item = () => props.item
  return (
    <Button
      testID={`result-${props.index}`}
      accessibilityLabel={item().title}
      class="flex-row items-center"
      style={{
        height: 42,
        paddingHorizontal: 12,
        gap: 8,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: props.active ? token('ring') : 'transparent',
        backgroundColor: props.active ? token('pill') : 'transparent'
      }}
      hoverStyle={{ backgroundColor: token('hover') }}
      onPress={() => item().open()}
    >
      <View class="items-center justify-center" style={{ width: 16, marginRight: 4 }}>
        <If
          when={item().icon}
          else={
            <View style={{ width: 8, height: 8, backgroundColor: '#00bc7d', borderRadius: 4 }} />
          }
        >
          {(name) => <Icon name={name()} size={14} />}
        </If>
      </View>
      <Label weight={600} size={14}>
        {item().title}
      </Label>
      <If when={item().time}>
        {(time) => (
          <Label size={11} ink="subtle">
            {age(time(), props.now)}
          </Label>
        )}
      </If>
      <If when={item().branch}>
        <Key text={item().branch ?? ''} />
      </If>
      <View class="flex-1" />
      <If when={item().project}>
        <View
          class="flex-row items-center bg-secondary"
          style={{
            gap: 6,
            paddingHorizontal: 8,
            height: item().tree ? 21 : 26,
            maxWidth: '44%',
            borderRadius: 8,
            borderWidth: 1,
            borderColor: token('border')
          }}
        >
          <Icon name={item().tree ? 'Square' : 'House'} size={item().tree ? 8 : 13} />
          <Label size={11} weight={600}>
            {item().project}
          </Label>
          <If when={item().tree}>
            <Label size={11} weight={500} ink="muted-foreground">{`·  ${item().tree}`}</Label>
          </If>
        </View>
      </If>
      <If when={props.active && props.index < 9}>
        <View class="flex-row items-center" style={{ gap: 2, opacity: 0.62 }}>
          <Key text={platform.os === 'macos' ? '⌘' : 'Ctrl'} />
          <Label size={9} ink="subtle">
            +
          </Label>
          <Key text={String(props.index + 1)} />
        </View>
      </If>
    </Button>
  )
}
export function Jump(props: ShellProps) {
  const app = props.app
  const scope = signal<Scope>('All')
  const project = signal('')
  const query = signal('')
  const rows = computed(() => destinations(app, query(), scope(), project()))
  const cursor = signal(0)
  const current = computed(() => Math.max(0, Math.min(cursor(), rows().length - 1)))
  const width = () => Math.min(900, windowSize().width - 32)
  const maxHeight = () => Math.max(160, Math.min(545, windowSize().height - 234))
  let scroll: ScrollRef | undefined
  function setCursor(i: number) {
    cursor.set(i)
    const before = rows().slice(0, i + 1)
    const y = before.length * 42 + new Set(before.map((item) => item.section)).size * 31
    scroll?.scrollTo({ y: Math.max(0, y - maxHeight() + 15), animated: false })
  }
  function move(delta: number) {
    const n = rows().length
    if (n) {
      setCursor((current() + n + delta) % n)
    }
  }
  function filter() {
    app.run(
      Menu.popup([
        ...scopes.map((value) => ({
          label: tr(value),
          checked: scope() === value,
          onSelect: () => {
            scope.set(value)
            setCursor(0)
          }
        })),
        { type: 'separator' },
        {
          label: tr('All projects'),
          checked: !project(),
          onSelect: () => {
            project.set('')
            setCursor(0)
          }
        },
        ...app.catalog.projects().map((item) => ({
          label: item.displayName,
          checked: project() === item.id,
          onSelect: () => {
            project.set(item.id)
            setCursor(0)
          }
        }))
      ])
    )
  }
  cleanup(keymap.bind({ up: () => move(-1), down: () => move(1), tab: filter }, { when: 'always' }))
  for (let i = 0; i < 9; i++) {
    cleanup(keymap.bind(`mod+${i + 1}`, () => rows()[i]?.open(), { when: 'always' }))
  }
  return (
    <View
      testID="jump"
      class="bg-panel"
      style={{
        position: 'absolute',
        top: Math.min(64, windowSize().height * 0.09),
        left: (windowSize().width - width()) / 2,
        width: width(),
        borderRadius: 14,
        borderWidth: 1,
        borderColor: token('border'),
        boxShadow: '0 28px 70px #00000040',
        overflow: 'hidden'
      }}
    >
      <View
        class="flex-row items-center"
        style={{
          marginTop: 12,
          marginHorizontal: 12,
          paddingHorizontal: 12,
          height: 58,
          gap: 12,
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 11
        }}
      >
        <Icon name="Search" size={16} ink="subtle" />
        <Input
          testID="query"
          autoFocus
          value={query()}
          placeholder={tr('Jump to...')}
          style={{
            flex: 1,
            height: 42,
            fontFamily: Geist,
            fontSize: 14,
            color: token('foreground'),
            placeholderColor: token('muted-foreground')
          }}
          onChange={(e) => {
            query.set(e.value)
            setCursor(0)
          }}
          onSubmit={() => rows()[current()]?.open()}
        />
        <Button
          testID="jump-filter"
          onPress={filter}
          class="flex-row items-center bg-background"
          style={{
            height: 24,
            borderWidth: 1,
            borderColor: token('border'),
            borderRadius: 7,
            gap: 4,
            paddingHorizontal: 7
          }}
          hoverStyle={{ backgroundColor: token('hover') }}
        >
          <Icon name="ListFilter" size={14} ink="foreground" />
          <Label size={12} weight={500}>
            {scope() === 'All'
              ? project()
                ? app.catalog.projects().find((p) => p.id === project())?.displayName
                : tr('Filter')
              : tr(scope())}
          </Label>
        </Button>
      </View>
      <Scroll
        ref={(node) => {
          scroll = node
        }}
        style={{ maxHeight: maxHeight(), paddingHorizontal: 12, paddingBottom: 15 }}
      >
        <If when={!rows().length}>
          <View class="items-center justify-center" style={{ height: 80 }}>
            <Label ink="muted-foreground">
              {query() ? tr('No results') : tr('Search workspaces, chats and terminals')}
            </Label>
          </View>
        </If>
        <Each of={rows()}>
          {(row, i) => (
            <View>
              <If when={row().section !== rows()[i() - 1]?.section}>
                <View class="justify-center" style={{ height: 31, paddingLeft: 12, paddingTop: 5 }}>
                  <Label weight={500} ink="subtle" size={11}>
                    {tr(row().section).toLocaleUpperCase()}
                  </Label>
                </View>
              </If>
              <Result item={row()} index={i()} active={current() === i()} now={app.clock()} />
            </View>
          )}
        </Each>
      </Scroll>
      <View
        class="flex-row justify-end items-center"
        style={{
          height: 38,
          borderTopWidth: 1,
          borderColor: token('border'),
          gap: 7,
          paddingHorizontal: 24
        }}
      >
        <Each of={hints}>
          {(hint) => (
            <View class="flex-row items-center" style={{ gap: 3 }}>
              <Key text={hint()[0]} />
              <Label size={10} ink="muted-foreground">
                {tr(hint()[1])}
              </Label>
            </View>
          )}
        </Each>
      </View>
    </View>
  )
}
