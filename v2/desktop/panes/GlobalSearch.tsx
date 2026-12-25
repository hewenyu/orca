/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import {
  Scroll,
  View,
  computed,
  effect,
  signal,
  token,
  keymap,
  type ViewRef,
  type InputRef,
  type Signal
} from 'nsh'
import { Button, Input } from 'nsh/base'
import { errorText, record, records } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { Geist, Icon, Label, Tool } from '../ui/controls'
import { FileIcon } from '../ui/FileIcon'
import { MatchPreview } from '../ui/MatchPreview'
import { selection } from '../ui/surfaces'
import {
  getSearchMatchPreviewParts,
  type SearchMatchPreviewParts
} from '../../../src/shared/file-search/search-match-preview'
import { openFile } from './files'

type Hit = {
  path: string
  line: number
  column: number
  parts: SearchMatchPreviewParts
  index: number
}
type Group = { path: string; rows: Hit[]; count: number }

function hits(result: unknown) {
  const groups: Group[] = []
  let index = 0
  if (!record(result)) {
    return { groups, total: 0, truncated: false }
  }
  for (const file of records(result.files)) {
    const path = file.relativePath
    if (typeof path !== 'string') {
      continue
    }
    const rows: Hit[] = []
    for (const match of records(file.matches)) {
      const { line, column, lineContent, matchLength, displayColumn, displayMatchLength } = match
      if (
        typeof line !== 'number' ||
        typeof column !== 'number' ||
        typeof lineContent !== 'string' ||
        typeof matchLength !== 'number'
      ) {
        continue
      }
      const parts = getSearchMatchPreviewParts({
        line,
        column,
        lineContent,
        matchLength,
        displayColumn: typeof displayColumn === 'number' ? displayColumn : undefined,
        displayMatchLength: typeof displayMatchLength === 'number' ? displayMatchLength : undefined
      })
      rows.push({ path, line, column, parts, index: index++ })
    }
    if (rows.length) {
      groups.push({
        path,
        rows,
        count: typeof file.matchCount === 'number' ? file.matchCount : rows.length
      })
    }
  }
  return {
    groups,
    total: typeof result.totalMatches === 'number' ? result.totalMatches : index,
    truncated: result.truncated === true
  }
}

function MatchRow(props: { hit: Hit; active: boolean; open: () => void }) {
  const ref = signal<ViewRef>()
  effect(() => {
    if (props.active) {
      ref()?.reveal({ vertical: 'nearest', animated: false })
    }
  })
  return (
    <View ref={(node) => ref.set(node)}>
      <Button
        testID={`match-${props.hit.index}`}
        accessibilityLabel={`${props.hit.path}:${props.hit.line}`}
        class="flex-row items-center"
        style={{
          ...selection(props.active),
          borderRadius: 6,
          paddingHorizontal: 6,
          minHeight: 25,
          gap: 8
        }}
        hoverStyle={{ backgroundColor: token('hover') }}
        onPress={props.open}
      >
        <View class="items-end" style={{ minWidth: 27 }}>
          <Label size={11} mono ink="muted-foreground">
            {String(props.hit.line)}
          </Label>
        </View>
        <MatchPreview parts={props.hit.parts} lines={2} />
      </Button>
    </View>
  )
}

function Pattern(props: { label: string; value: Signal<string> }) {
  return (
    <Input
      value={props.value()}
      placeholder={props.label}
      onChange={(e) => props.value.set(e.value)}
      style={{
        height: 26,
        marginHorizontal: 8,
        borderWidth: 1,
        borderColor: token('border'),
        paddingHorizontal: 8,
        borderRadius: 7,
        fontFamily: Geist,
        fontSize: 12,
        color: token('foreground'),
        backgroundColor: token('background'),
        placeholderColor: token('subtle')
      }}
    />
  )
}
export function GlobalSearch(props: ShellProps & { query: Signal<string> }) {
  const { app, query } = props
  const input = signal<InputRef>()
  const casing = signal(false)
  const word = signal(false)
  const regex = signal(false)
  const filter = signal(false)
  const include = signal('')
  const exclude = signal('')
  const result = signal<Group[]>([])
  const collapsed = signal(new Set<string>())
  const visible = computed(() =>
    result().flatMap((group) => (collapsed().has(group.path) ? [] : group.rows))
  )
  const focused = signal(false)
  const cursor = signal(0)
  const selected = computed(() => visible()[cursor()] ?? visible()[0])
  function toggle(path: string) {
    const next = new Set(collapsed())
    if (next.has(path)) {
      next.delete(path)
    } else {
      next.add(path)
    }
    collapsed.set(next)
    cursor.set(0)
  }
  effect(() => {
    const hits = visible()
    if (!focused() || !hits.length || app.surface()) {
      return
    }
    function move(delta: number) {
      cursor.update((i) => (i + delta + hits.length) % hits.length)
    }
    return keymap.bind({ up: () => move(-1), down: () => move(1) }, { when: 'always' })
  })
  const message = signal('')
  const hasQuery = computed(() => !!query().trim())
  const open = (hit?: Hit) => {
    if (hit) {
      app.run(openFile(app, hit.path, hit.line, hit.column))
    }
  }
  effect(() => {
    app.searchFocus()
    input()?.focus()
  })
  effect(() => {
    const id = app.catalog.activeId()
    const text = query().trim()
    const params = {
      worktree: `id:${id}`,
      query: text,
      caseSensitive: casing(),
      wholeWord: word(),
      useRegex: regex(),
      includePattern: include().trim() || undefined,
      excludePattern: exclude().trim() || undefined,
      maxResults: 500
    }
    app.filesVersion()
    result.set([])
    cursor.set(0)
    collapsed.set(new Set())
    message.set('')
    if (!id || !text) {
      return
    }
    message.set('Searching…')
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void app.client
        .call('files.search', params, 30000, controller.signal)
        .then((response) => {
          if (!controller.signal.aborted) {
            const { groups, total, truncated } = hits(response)
            result.set(groups)
            message.set(
              groups.length === 0
                ? tr('No results')
                : total === 1 && !truncated
                  ? tr('1 result in 1 file')
                  : tr(
                      groups.length === 1
                        ? '{{matches}} results in 1 file'
                        : '{{matches}} results in {{count}} files',
                      { matches: String(total) + (truncated ? '+' : ''), count: groups.length }
                    )
            )
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            message.set(errorText(error))
          }
        })
    }, 135)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  })
  return (
    <View
      style={{
        flexGrow: hasQuery() ? 1 : 0,
        flexShrink: 1,
        minHeight: 0,
        gap: 5,
        paddingBottom: 7,
        paddingTop: 2
      }}
    >
      <View
        class="flex-row items-center bg-background"
        style={{
          height: 28,
          marginHorizontal: 8,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: token('ring'),
          paddingLeft: 8,
          paddingRight: 3,
          gap: 1
        }}
      >
        <Icon name="Search" size={12} ink="subtle" />
        <Input
          autoFocus
          testID="search-query"
          ref={(node) => input.set(node)}
          value={query()}
          placeholder={tr('Search')}
          onChange={(e) => query.set(e.value)}
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          onSubmit={() => open(selected())}
          style={{
            fontFamily: Geist,
            marginLeft: 4,
            flex: 1,
            height: 26,
            color: token('foreground'),
            placeholderColor: token('subtle'),
            fontSize: 12
          }}
        />
        <Tool
          name="X"
          size={11}
          side={24}
          label={tr('Clear search')}
          testID="clear-search"
          onPress={() => {
            if (query()) {
              query.set('')
              input()?.focus()
            } else {
              app.filesSearch.set(false)
            }
          }}
        />
        <Tool
          name="CaseSensitive"
          size={13}
          side={24}
          active={casing()}
          label={tr('Match case')}
          testID="case-sensitive"
          onPress={() => casing.update((v) => !v)}
        />
        <Tool
          name="WholeWord"
          size={13}
          side={24}
          active={word()}
          label={tr('Match whole word')}
          testID="whole-word"
          onPress={() => word.update((v) => !v)}
        />
        <Tool
          name="Regex"
          size={13}
          side={24}
          active={regex()}
          label={tr('Use regular expression')}
          testID="regex"
          onPress={() => regex.update((v) => !v)}
        />
        <Tool
          name="ListFilter"
          size={14}
          side={24}
          active={filter() || !!include() || !!exclude()}
          label={tr('Filter files')}
          testID="patterns"
          onPress={() => filter.update((v) => !v)}
        />
      </View>
      <If when={filter()}>
        <Pattern label={tr('Files to include')} value={include} />
        <Pattern label={tr('Files to exclude')} value={exclude} />
      </If>
      <If when={hasQuery()}>
        <View style={{ paddingHorizontal: 10, paddingVertical: 4 }}>
          <Label size={11} ink="muted-foreground" lines={4}>
            {message()}
          </Label>
        </View>
        <Scroll class="flex-1" style={{ paddingHorizontal: 6 }}>
          <Each of={result()} key={(group) => group.path}>
            {(group, index) => (
              <View>
                <Button
                  class="flex-row items-center"
                  testID={`search-file-${index()}`}
                  accessibilityLabel={group().path}
                  style={{ height: 28, gap: 5, borderRadius: 6, paddingHorizontal: 5 }}
                  hoverStyle={{ backgroundColor: token('hover') }}
                  onPress={() => toggle(group().path)}
                >
                  <Icon
                    name={collapsed().has(group().path) ? 'ChevronRight' : 'ChevronDown'}
                    size={12}
                  />
                  <FileIcon path={group().path} size={14} />
                  <Label size={12} weight={500}>
                    {group().path.split('/').at(-1)}
                  </Label>
                  <Label size={11} grow ink="muted-foreground">
                    {group().path.split('/').slice(0, -1).join('/')}
                  </Label>
                  <View
                    class="bg-secondary items-center justify-center"
                    style={{ minWidth: 20, height: 17, paddingHorizontal: 5, borderRadius: 9 }}
                  >
                    <Label size={11} weight={500}>
                      {String(group().count)}
                    </Label>
                  </View>
                </Button>
                <If when={!collapsed().has(group().path)}>
                  <Each of={group().rows}>
                    {(hit) => (
                      <MatchRow
                        hit={hit()}
                        active={focused() && selected()?.index === hit().index}
                        open={() => open(hit())}
                      />
                    )}
                  </Each>
                </If>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}
