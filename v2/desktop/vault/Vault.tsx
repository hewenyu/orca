/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { age, tr } from '../i18n/language'
import { Scroll, View, token, signal, computed, Text, platform } from 'nsh'
import { Input, Button } from 'nsh/base'
import type { ShellProps } from '../shell/desktop'
import { Action, Geist, Icon, Label, Tool } from '../ui/controls'
import { agentNames } from '../workspaces/agents'
import { filters, indexChange } from './filters'
import { history, type History } from './history'
import { Entry } from './Entry'
import type { Scope } from './records'

const scopes: Scope[] = ['workspace', 'project', 'all']
const scopeNames = { workspace: 'Workspace', project: 'Project', all: 'All' }
function ScopeTabs(props: { h: History }) {
  const { h } = props
  return (
    <View
      class="flex-row"
      style={{
        height: 28,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: token('border'),
        overflow: 'hidden'
      }}
    >
      <Each of={scopes}>
        {(scope) => (
          <Button
            class="flex-1 items-center justify-center"
            style={{
              backgroundColor: h.scope() === scope() ? token('pill') : 'transparent',
              borderRightWidth: scope() === 'all' ? 0 : 1,
              borderColor: token('border')
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
            testID={`vault-${scope()}`}
            onPress={() => h.scope.set(scope())}
          >
            <Label size={11} weight={500}>
              {scopeNames[scope()]}
            </Label>
          </Button>
        )}
      </Each>
    </View>
  )
}
function Report(props: ShellProps & { h: History }) {
  const { app, h } = props
  const expanded = signal(false)
  const ageText = () => age(h.scanned(), app.clock())
  const warnings = computed(() => [h.indexWarning(), ...h.issues()].filter(Boolean))
  const label = () =>
    h.loading()
      ? h.progress() || 'Scanning history…'
      : h.searching()
        ? 'Searching…'
        : h.error() || h.searchError()
          ? 'Could not refresh'
          : warnings().length
            ? 'Review scan details'
            : h.query().trim()
              ? tr(h.fullText() ? '{{count}} indexed results' : '{{count}} preview results', {
                  count: h.rows().length
                })
              : 'History refreshed'
  return (
    <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: token('border') }}>
      <Button
        testID="vault-report"
        class="flex-row items-center"
        style={{ height: 32, gap: 6, paddingHorizontal: 14 }}
        onPress={() => expanded.update((v) => !v)}
      >
        <Icon
          name={
            warnings().length || h.error() || h.searchError()
              ? 'TriangleAlert'
              : h.loading() || h.searching()
                ? 'Clock'
                : 'Check'
          }
          size={12}
        />
        <Label size={11} ink="muted-foreground" grow>
          {tr(label())}
        </Label>
        <If when={h.scanned() && !h.loading()}>
          <Label ink="muted-foreground" size={11}>
            {ageText() === 'now' ? tr('Just now') : ageText()}
          </Label>
        </If>
        <Icon name={expanded() ? 'ChevronUp' : 'ChevronDown'} size={11} />
      </Button>
      <If when={expanded()}>
        <View style={{ gap: 6, paddingHorizontal: 14, paddingBottom: 9 }}>
          <Label size={12}>
            {tr(platform.os === 'linux' ? 'Local Linux' : 'This computer')} · {h.indexSummary()}
          </Label>
          <Each of={warnings().slice(0, 3)}>
            {(message) => (
              <Label ink="notice" lines={3} size={11}>
                {message()}
              </Label>
            )}
          </Each>
          <View class="flex-row">
            <Action
              label={h.indexed() ? tr('Disable full-text search…') : tr('Enable full-text search…')}
              testID="vault-toggle-index"
              onPress={() => indexChange(app, h)}
            />
          </View>
        </View>
      </If>
    </View>
  )
}
export function Vault(props: ShellProps) {
  const { app } = props
  const h = history(app)
  const empty = () => !h.rows().length && !h.loading() && !h.searching()
  const problem = () => h.error() || h.searchError()
  const shown = signal(50)
  const page = () => h.rows().slice(0, shown())
  return (
    <View class="flex-1 min-h-0" testID="vault">
      <View style={{ gap: 8, paddingHorizontal: 10, paddingVertical: 8 }}>
        <View class="flex-row items-center" style={{ gap: 3 }}>
          <View class="flex-1">
            <Label size={12} weight={600}>
              {tr('Agent Session History')}
            </Label>
            <Label ink="muted-foreground" size={11}>
              {h.indexed() ? tr('Indexed history') : tr('Local history')}
            </Label>
          </View>
          <View class="flex-row items-center" style={{ gap: 4, maxWidth: 88 }}>
            <Icon name="Server" size={12} ink="foreground" />
            <Label size={11}>{tr(platform.os === 'linux' ? 'Local Linux' : 'This computer')}</Label>
          </View>
          <Tool
            name="ListFilter"
            label={tr('Filter sessions')}
            testID="vault-filter"
            active={!!h.agent() || h.newest()}
            size={13}
            side={24}
            onPress={() => filters(app, h)}
          />
          <Tool
            name="RefreshCw"
            label={tr('Refresh history')}
            testID="vault-refresh"
            size={13}
            side={24}
            onPress={h.refresh}
          />
        </View>
        <ScopeTabs h={h} />
        <View
          class="flex-row items-center"
          style={{
            gap: 6,
            paddingHorizontal: 9,
            borderWidth: 1,
            borderColor: token('border'),
            borderRadius: 8,
            height: 32,
            backgroundColor: token('muted')
          }}
        >
          <Icon name="Search" size={13} />
          <Input
            value={h.query()}
            testID="vault-query"
            placeholder={tr('Search sessions')}
            onChange={(e) => {
              shown.set(50)
              h.query.set(e.value)
            }}
            style={{
              height: 30,
              flex: 1,
              fontSize: 12,
              fontFamily: Geist,
              color: token('foreground'),
              placeholderColor: token('muted-foreground')
            }}
          />
          <If when={h.query()}>
            <Tool
              name="X"
              label={tr('Clear search')}
              testID="vault-clear"
              side={19}
              size={11}
              onPress={() => h.query.set('')}
            />
          </If>
        </View>
        <If when={h.agent()}>
          {(agent) => (
            <Button
              class="flex-row items-center"
              style={{ gap: 6 }}
              testID="clear-agent"
              onPress={() => h.agent.set(undefined)}
            >
              <Label size={11} weight={500}>
                {agentNames[agent()]}
              </Label>
              <Icon name="X" size={11} />
            </Button>
          )}
        </If>
      </View>
      <Report app={app} h={h} />
      <If when={problem()}>
        <View style={{ padding: 12 }}>
          <Label lines={6} size={12} ink="destructive">
            {problem()}
          </Label>
        </View>
      </If>
      <If when={h.query().trim() && !h.indexed() && !h.loading()}>
        <View style={{ padding: 10, gap: 6 }}>
          <Label size={11} ink="muted-foreground" lines={3}>
            {tr('Searching the loaded titles and previews only.')}
          </Label>
          <View class="flex-row">
            <Action
              label={tr('Enable full-text search…')}
              testID="vault-enable"
              onPress={() => indexChange(app, h)}
            />
          </View>
        </View>
      </If>
      <If when={empty() && !problem()}>
        <View class="flex-1 items-center justify-center" style={{ gap: 12, padding: 20 }}>
          <Icon name="Archive" size={28} ink="subtle" />
          <Text
            style={{
              fontFamily: Geist,
              fontSize: 14,
              fontWeight: 500,
              color: token('muted-foreground')
            }}
          >
            {h.query().trim() ? tr('No matching sessions') : tr('No agent sessions found')}
          </Text>
          <If when={!h.fullText() && h.more()}>
            <Action label={tr('Load earlier sessions')} onPress={h.showMore} />
          </If>
        </View>
      </If>
      <If when={!empty()}>
        <Scroll class="flex-1 min-h-0">
          <Each of={page()} key={(item) => item.key}>
            {(row, index) => <Entry app={app} h={h} row={row()} index={index()} />}
          </Each>
          <If when={h.rows().length > shown() || h.cursor() || (!h.fullText() && h.more())}>
            <View style={{ padding: 10 }}>
              <Action
                label={tr('Show more')}
                disabled={h.searching()}
                testID="vault-more"
                onPress={() => {
                  if (h.rows().length > shown()) {
                    shown.update((n) => n + 50)
                  } else if (h.fullText()) {
                    void h.next()
                  } else {
                    h.showMore()
                  }
                }}
              />
            </View>
          </If>
        </Scroll>
      </If>
    </View>
  )
}
