/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, computed, token, effect, type InputRef } from 'nsh'
import { Button, Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { bind } from '../shortcuts/dispatch'
import { Geist, Icon, Label, Tool } from '../ui/controls'
import { agentLabel } from './Bundled'
import { names, type Skill } from './operations'

const kinds = [
  { value: '', label: 'All' },
  { value: 'home', label: 'Home' },
  { value: 'repo', label: 'Workspace' },
  { value: 'bundled', label: 'Bundled' },
  { value: 'plugin', label: 'Plugins' }
]
export function sourceName(source: string) {
  return tr(kinds.find((item) => item.value === source)?.label ?? source)
}

type Props = ShellProps & {
  rows: Skill[]
  providers: string[]
  source: string
  selectSource: (source: string) => void
  provider: string
  selectProvider: (provider: string) => void
  query: string
  search: (text: string) => void
  filtered: boolean
  clear: () => void
}
export function Filters(props: Props) {
  let input: InputRef | undefined
  const shortcut = () => props.app.shortcuts.bindings('settings.search')[0]
  effect(() =>
    bind(props.app, {
      'settings.search': () => {
        input?.focus()
        input?.setSelection(0, props.query.length)
      }
    })
  )
  const tabs = computed(() =>
    kinds
      .map(({ value, label }) => ({
        value,
        label,
        count:
          (value
            ? props.rows.filter((skill) => skill.sourceKind === value).length
            : props.rows.length) + (!value || value === 'bundled' ? names.length : 0)
      }))
      .filter((tab) => tab.value !== 'plugin' || tab.count || tab.value === props.source)
  )
  function openFilters() {
    const agents = new Set([
      'agent-skills',
      'codex',
      'claude',
      ...props.providers,
      ...props.rows.flatMap((s) => s.providers)
    ])
    void Menu.popup(
      ['', ...agents].map((value) => ({
        label: value ? agentLabel(value) : tr('All agents'),
        checked: props.provider === value,
        onSelect: () => props.selectProvider(value)
      }))
    )
  }
  return (
    <View
      class="flex-row items-center"
      style={{
        minHeight: 42,
        paddingHorizontal: 23,
        gap: 9,
        flexWrap: 'wrap',
        borderBottomWidth: 1,
        borderColor: token('border')
      }}
    >
      <View class="flex-row items-center" style={{ gap: 17, flexWrap: 'wrap' }}>
        <Each of={tabs()} key={(item) => item.value}>
          {(item) => (
            <Button
              class="flex-row items-center"
              testID={`skills-tab-${item().value || 'all'}`}
              onPress={() => props.selectSource(item().value)}
              style={{
                minHeight: 41,
                gap: 6,
                borderBottomWidth: 2,
                borderColor: item().value === props.source ? token('foreground') : 'transparent'
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
            >
              <Label
                size={12}
                weight={500}
                ink={item().value === props.source ? 'foreground' : 'muted-foreground'}
              >
                {tr(item().label)}
              </Label>
              <Label size={11} ink="muted-foreground">
                {String(item().count)}
              </Label>
            </Button>
          )}
        </Each>
      </View>
      <View class="flex-1" />
      <View class="flex-row items-center" style={{ gap: 7, paddingVertical: 5, flexWrap: 'wrap' }}>
        <Button
          testID="skills-agent"
          class="flex-row items-center"
          onPress={openFilters}
          style={{
            minHeight: 29,
            borderWidth: 1,
            borderRadius: 8,
            paddingHorizontal: 9,
            gap: 5,
            borderColor: token('border'),
            backgroundColor: props.provider ? token('muted') : 'transparent'
          }}
          hoverStyle={{ backgroundColor: token('hover') }}
        >
          <Icon name="ListFilter" size={15} ink="foreground" />
          <Label size={12} weight={500}>
            {props.provider ? agentLabel(props.provider) : tr('Filters')}
          </Label>
        </Button>
        <View
          class="flex-row items-center"
          style={{
            width: 208,
            gap: 6,
            paddingHorizontal: 9,
            borderRadius: 8,
            borderColor: token('border'),
            borderWidth: 1
          }}
        >
          <Icon name="Search" />
          <Input
            ref={(node) => {
              input = node
            }}
            testID="skills-search"
            value={props.query}
            onChange={(e) => props.search(e.value)}
            placeholder={tr('Search skills')}
            style={{
              flex: 1,
              minWidth: 0,
              height: 27,
              borderWidth: 0,
              paddingHorizontal: 1,
              fontFamily: Geist,
              fontSize: 13,
              color: token('foreground'),
              backgroundColor: 'transparent',
              placeholderColor: token('muted-foreground')
            }}
          />
          <If
            when={props.filtered}
            else={
              <If when={shortcut()}>{(binding) => <ShortcutKeyCombo binding={binding()} />}</If>
            }
          >
            <Tool
              testID="skills-clear"
              name="X"
              label={tr('Clear filters')}
              onPress={props.clear}
              size={12}
              side={22}
            />
          </If>
        </View>
      </View>
    </View>
  )
}
