/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { bind } from './dispatch'
import { computed, signal, View, Scroll, windowSize, effect, type InputRef } from 'nsh'
import { Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { formatKeybinding } from '../../../src/shared/keybindings/formatting'
import type { KeybindingDefinition } from '../../../src/shared/keybindings/types'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Action, Label, Row, Tool } from '../ui/controls'
import { Group, Line, Title, Pick } from '../settings/controls'
import { Binding, inputStyle } from './Binding'
import { title, category } from './titles'

const filters = ['All', 'Modified', 'Unassigned', 'Conflicts'] as const
type Filter = (typeof filters)[number]
function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/⇧/g, 'shift')
    .replace(/⌘/g, 'cmd')
    .replace(/⌥/g, 'alt')
    .replace(/control/g, 'ctrl')
    .replace(/\s+/g, '')
}
export function Keyboard(props: ShellProps) {
  const { app } = props
  const keys = app.shortcuts
  const query = signal('')
  let input: InputRef | undefined
  effect(() =>
    bind(app, {
      'page.search': () => {
        input?.focus()
        input?.setSelection(0, query().length)
      }
    })
  )
  const filter = signal<Filter>('All')
  const narrow = () => windowSize().width < 1080
  const results = computed(() => {
    const needle = normalize(query())
    return keys.definitions().filter((item) => {
      if (!needle) {
        return true
      }
      const chords = keys.bindings(item.id)
      return [
        item.id,
        item.title,
        item.group,
        title(item),
        category(item.group),
        ...item.searchKeywords,
        ...chords,
        ...chords.map((c) => formatKeybinding(c, keys.os()).join('+'))
      ].some((word) => normalize(word).includes(needle))
    })
  })
  function matches(item: KeybindingDefinition, kind: Filter) {
    switch (kind) {
      case 'All':
        return true
      case 'Modified':
        return keys.modified(item.id)
      case 'Unassigned':
        return !keys.bindings(item.id).length
      case 'Conflicts':
        return keys.conflicts().some((c) => c.actionIds.includes(item.id))
    }
  }
  const visible = computed(() => results().filter((d) => matches(d, filter())))
  const grouped = computed(() => {
    const groups = new Map<string, KeybindingDefinition[]>()
    for (const item of visible()) {
      groups.set(item.group, [...(groups.get(item.group) ?? []), item])
    }
    return Array.from(groups, ([name, items]) => ({ name, items }))
  })
  function fileMenu() {
    app.run(
      Menu.popup([
        {
          label: tr('Open in editor'),
          onSelect: () => app.run(app.client.call('keybindings.openFile', {}))
        },
        {
          label: tr('Show in folder'),
          onSelect: () => app.run(app.client.call('keybindings.revealFile', {}))
        },
        { label: tr('Reload shortcuts'), onSelect: () => app.run(keys.reload()) }
      ])
    )
  }
  return (
    <View style={{ gap: 20 }}>
      <Title title={tr('Shortcuts')} subtitle={tr('Keyboard shortcuts for common actions.')} />
      <Group>
        <Line title={tr('Terminal shortcuts')} description={tr('Shortcut priority')} first>
          <Pick
            id="shortcut-policy"
            choices={[
              { value: 'app', label: tr('Sunshine first') },
              { value: 'terminal', label: tr('Terminal first') }
            ]}
            value={app.terminalShortcuts() ? 'app' : 'terminal'}
            change={(v) => app.prefs.device.enable('appShortcuts', v === 'app')}
          />
        </Line>
      </Group>
      <View class="flex-row items-start gap-4">
        <View class="flex-1" style={{ gap: 6 }}>
          <Label size={15} weight={600}>
            {tr('Keyboard shortcuts')}
          </Label>
          <Label ink="muted-foreground" size={12} lines={4}>
            {tr('Customize shortcuts visually or edit {{path}} directly.', {
              path: keys.snapshot()?.path ?? 'keybindings.json'
            })}
          </Label>
        </View>
        <Action testID="keybindings-file" label={tr('Edit file')} onPress={fileMenu} />
        <Tool
          name="RotateCcw"
          label={tr('Reload shortcuts')}
          onPress={() => app.run(keys.reload())}
        />
      </View>
      <If when={!!keys.error()}>
        <Label ink="destructive" lines={4}>
          {keys.error()}
        </Label>
      </If>
      <Each of={keys.snapshot()?.diagnostics ?? []}>
        {(d) => (
          <Label ink="destructive" size={12} lines={4}>
            {d().message}
          </Label>
        )}
      </Each>
      <View style={{ flexDirection: narrow() ? 'column' : 'row', gap: 20 }}>
        <View style={{ width: narrow() ? undefined : 252, gap: 9 }}>
          <View class="flex-row items-center">
            <Label size={13} grow weight={500}>
              {tr('Find shortcuts')}
            </Label>
            <Label
              size={12}
              ink="muted-foreground"
            >{`${visible().length}/${keys.definitions().length}`}</Label>
          </View>
          <View class="flex-row items-center">
            <Input
              testID="shortcut-query"
              ref={(node) => {
                input = node
              }}
              placeholder={tr('Search command or keys')}
              style={inputStyle()}
              value={query()}
              onChange={(e) => query.set(e.value)}
            />
            <If when={!!query()}>
              <Tool
                name="X"
                testID="shortcut-clear"
                label={tr('Clear')}
                onPress={() => query.set('')}
              />
            </If>
          </View>
          <View style={{ marginTop: 12, gap: 3 }}>
            <Label weight={600} size={12} ink="muted-foreground">
              {tr('STATUS')}
            </Label>
            <Each of={[...filters]} key={(f) => f}>
              {(f) => (
                <Row
                  testID={`shortcut-${f()}`}
                  label={tr(f())}
                  active={f() === filter()}
                  onPress={() => filter.set(f())}
                  shortcut={String(results().filter((d) => matches(d, f())).length)}
                />
              )}
            </Each>
          </View>
        </View>
        <Scroll
          testID="shortcut-list"
          style={{
            flex: narrow() ? undefined : 1,
            minWidth: 0,
            height: Math.max(335, windowSize().height - 375)
          }}
        >
          <View style={{ gap: 20, paddingBottom: 10, paddingRight: 6 }}>
            <If when={!visible().length}>
              <Label ink="muted-foreground">{tr('No results')}</Label>
            </If>
            <Each of={grouped()} key={(g) => g.name}>
              {(group) => (
                <Group title={category(group().name)}>
                  <Each of={group().items} key={(item) => item.id}>
                    {(item, i) => <Binding app={app} item={item()} first={i() === 0} />}
                  </Each>
                </Group>
              )}
            </Each>
          </View>
        </Scroll>
      </View>
    </View>
  )
}
