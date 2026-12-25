/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Scroll, View, computed, effect, signal, token, type InputRef, type Signal } from 'nsh'
import { Button, Input } from 'nsh/base'
import { errorText, record, records } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { Geist, Icon, Label, Tool } from '../ui/controls'
import { openFile } from './files'

type Hit = { path: string; line: number; content: string }
function hits(result: unknown) {
  const found: Hit[] = []
  if (record(result)) {
    for (const file of records(result.files)) {
      if (typeof file.relativePath !== 'string') {
        continue
      }
      for (const match of records(file.matches)) {
        if (typeof match.line === 'number' && typeof match.lineContent === 'string') {
          found.push({
            path: file.relativePath,
            line: match.line,
            content: match.lineContent.trim().slice(0, 500)
          })
        }
      }
    }
  }
  return found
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
  const result = signal<Hit[]>([])
  const message = signal('')
  const hasQuery = computed(() => !!query().trim())
  const open = (hit?: Hit) => {
    if (hit) {
      app.run(openFile(app, hit.path, hit.line))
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
            const rows = hits(response)
            result.set(rows)
            const count = new Set(rows.map((hit) => hit.path)).size
            message.set(
              rows.length === 0
                ? tr('No results')
                : rows.length === 1
                  ? tr('1 result in 1 file')
                  : tr('{{matches}} results in {{count}} files', {
                      matches: String(rows.length) + (rows.length === 500 ? '+' : ''),
                      count
                    })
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
          onSubmit={() => open(result()[0])}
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
          <Each of={result()}>
            {(row, index) => (
              <Button
                testID={`match-${index()}`}
                accessibilityLabel={`${row().path}:${row().line}`}
                style={{ borderRadius: 6, paddingHorizontal: 7, paddingVertical: 5, gap: 3 }}
                hoverStyle={{ backgroundColor: token('hover') }}
                onPress={() => open(row())}
              >
                <View class="flex-row items-center gap-1">
                  <Icon name="FileText" size={12} />
                  <Label size={12} weight={500}>{`${row().path}:${row().line}`}</Label>
                </View>
                <View style={{ paddingLeft: 16 }}>
                  <Label size={12} ink="muted-foreground" lines={2}>
                    {row().content}
                  </Label>
                </View>
              </Button>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}
