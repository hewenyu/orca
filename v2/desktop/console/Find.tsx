/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { terminalAppearance } from './appearance'
import { linkAt } from '../inspector/link-previews'
import { LinkPreview } from '../inspector/LinkPreview'
import { tr } from '../i18n/language'
import type { Desktop } from '../shell/desktop'
import { bind } from '../shortcuts/dispatch'
import { Clipboard, View, token, computed, effect, signal, keymap, cleanup } from 'nsh'
import {
  Editor,
  Input,
  type EditorRef,
  type EditorSearchResult,
  type TerminalRef,
  type EditorSelection
} from 'nsh/base'
import { terminalDisplayWidth } from '../../../src/shared/terminal/display-width/terminal-display-width'
import { elevation } from '../ui/surfaces'
import { Geist, Tool, Label } from '../ui/controls'
import { errorText } from '../shell/catalog'

/** The emulator stays mounted and attached. NSH exposes its scrollback as a text snapshot. */
export function Find(props: {
  app: Desktop
  all?: boolean
  terminal: TerminalRef
  grid?: { cols: number; rows: number }
  revision: number
  scrolled: boolean
  restore: () => void
  active: boolean
  close: () => void
  fontSize: number
  lineHeight: number
}) {
  const colors = terminalAppearance(props.app)
  const ref = signal<EditorRef>()
  const query = signal('')
  const selection = signal<EditorSelection>()
  const captured = signal(-1)
  const focused = signal(false)
  const sensitive = signal(false)
  const regex = signal(false)
  const count = signal<EditorSearchResult>({ count: 0 })
  const text = signal('')
  const lines = computed(() => text().split('\n'))
  const highlight = computed(() => {
    const grid = props.grid
    const match = selection()
    if (
      !query() ||
      !grid ||
      !match ||
      (props.scrolled && lines().length > grid.rows) ||
      !grid.cols ||
      !grid.rows ||
      props.revision !== captured() ||
      count().current == null ||
      match.anchor.line !== match.head.line
    ) {
      return
    }
    const row = match.anchor.line - Math.max(0, lines().length - grid.rows)
    if (row < 0 || row >= grid.rows) {
      return
    }
    const line = lines()[match.anchor.line]
    if (line == null) {
      return
    }
    const start = Math.min(match.anchor.column, match.head.column)
    const end = Math.max(match.anchor.column, match.head.column)
    const left = terminalDisplayWidth(line.slice(0, start))
    const width = terminalDisplayWidth(line.slice(start, end))
    if (left + width > grid.cols || !width) {
      return
    }
    return {
      left: (left / grid.cols) * 100,
      width: (width / grid.cols) * 100,
      top: row * props.lineHeight
    }
  })
  const expanded = () => props.all || !highlight()
  const avoid = computed(() => {
    const rect = highlight()
    if (!rect || !props.grid) {
      return false
    }
    const remaining = ((100 - rect.left - rect.width) * props.grid.cols) / 100
    return rect.top < 46 && remaining * props.fontSize * 0.6 < 380
  })
  const link = signal('')
  const error = signal('')
  const loading = signal(false)
  const options = computed(() => ({ query: query(), caseSensitive: sensitive(), regex: regex() }))
  const next = () => ref()?.run('findNext')
  const previous = () => ref()?.run('findPrevious')
  let selected: ReturnType<typeof options> | undefined
  function showMatch(result: EditorSearchResult) {
    count.set(result)
    if (result.count > 0 && result.current == null && selected !== options()) {
      selected = options()
      next()
    }
  }
  let dead = false
  cleanup(() => {
    dead = true
  })
  async function refresh() {
    if (loading()) {
      return
    }
    loading.set(true)
    try {
      const revision = props.revision
      const snapshot = await props.terminal.text()
      if (!dead) {
        selected = undefined
        link.set('')
        text.set(snapshot)
        captured.set(revision)
        error.set('')
      }
    } catch (reason) {
      if (!dead) {
        error.set(errorText(reason))
      }
    } finally {
      if (!dead) {
        loading.set(false)
      }
    }
  }
  void refresh()
  const changed = computed(() => captured() >= 0 && props.revision !== captured())
  effect(() => {
    if (!changed() || loading() || props.all || error()) {
      return
    }
    const timer = setTimeout(() => void refresh(), 300)
    return () => clearTimeout(timer)
  })
  let selectedAll = false
  effect(() => {
    const node = ref()
    if (!node || !props.active) {
      return
    }
    if (props.all && !selectedAll && text()) {
      selectedAll = true
      node.run('selectAll')
    }
    return bind(props.app, {
      'terminal.copySelection': () =>
        props.app.run(
          node.selectedText().then((text) => (text ? Clipboard.writeText(text) : undefined))
        ),
      'terminal.selectAll': () => {
        node.run('selectAll')
      }
    })
  })
  effect(() => {
    if (!props.active) {
      return
    }
    return keymap.bind('escape', props.close, { when: 'always' })
  })
  effect(() => {
    if (focused() && props.active) {
      return keymap.bind({ 'shift+enter': previous, 'mod+g': next }, { when: 'always' })
    }
  })
  return (
    <>
      <If when={highlight()}>
        {(rect) => (
          <View
            testID="terminal-match"
            style={{
              position: 'absolute',
              pointerEvents: 'none',
              zIndex: 3,
              top: rect().top,
              left: `${rect().left}%`,
              width: `${rect().width}%`,
              height: props.lineHeight,
              borderRadius: 2,
              backgroundColor: '#f59e0b59',
              boxShadow: 'inset 0 0 0 1px #f59e0bd9'
            }}
          />
        )}
      </If>
      <View
        testID="terminal-find"
        class="bg-popover"
        style={{
          position: 'absolute',
          zIndex: 5,
          maxHeight: '96%',
          top: avoid() ? undefined : 6,
          bottom: avoid() ? 6 : undefined,
          right: 8,
          width: 370,
          maxWidth: '96%',
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 9,
          boxShadow: elevation.floating,
          paddingHorizontal: 5,
          paddingVertical: 4
        }}
      >
        <View class="flex-row items-center" style={{ height: 26, gap: 1 }}>
          <Input
            autoFocus
            testID="terminal-query"
            placeholder={tr('Search...')}
            value={query()}
            onChange={(e) => query.set(e.value)}
            onFocus={() => focused.set(true)}
            onBlur={() => focused.set(false)}
            onSubmit={next}
            style={{
              height: 25,
              fontFamily: Geist,
              fontSize: 13,
              flex: 1,
              minWidth: 0,
              color: token('foreground'),
              placeholderColor: token('muted-foreground'),
              paddingHorizontal: 5
            }}
          />
          <If when={query()}>
            <Label size={11} ink="muted-foreground">
              {count().current == null
                ? String(count().count)
                : `${(count().current ?? 0) + 1}/${count().count}`}
            </Label>
          </If>
          <Tool
            name="CaseSensitive"
            label={tr('Match case')}
            side={24}
            active={sensitive()}
            onPress={() => sensitive.update((v) => !v)}
          />
          <Tool
            name="Regex"
            label={tr('Regular expression')}
            testID="terminal-regex"
            side={24}
            active={regex()}
            onPress={() => regex.update((v) => !v)}
          />
          <Tool name="ChevronUp" side={24} label={tr('Previous match')} onPress={previous} />
          <Tool
            name="ChevronDown"
            side={24}
            label={tr('Next match')}
            testID="terminal-next"
            onPress={next}
          />
          <View style={{ width: 1, height: 15, backgroundColor: token('border') }} />
          <If when={props.scrolled && lines().length > (props.grid?.rows ?? 0)}>
            <Tool
              name="ArrowDownToLine"
              side={22}
              size={13}
              label={tr('Resume highlighting after scrolling to the bottom')}
              onPress={props.restore}
            />
          </If>
          <Tool
            name="RefreshCw"
            label={tr('Refresh scrollback')}
            testID="refresh-scrollback"
            side={22}
            size={12}
            disabled={loading()}
            onPress={() => void refresh()}
          />
          <Tool
            name="X"
            side={23}
            label={tr('Close search')}
            testID="close-scrollback"
            onPress={props.close}
          />
        </View>
        <If when={query() || props.all}>
          <View
            style={{
              flexShrink: 1,
              minHeight: 0,
              height: expanded() ? props.lineHeight * (props.all ? 9 : 4) + 8 : 1,
              opacity: expanded() ? 1 : 0,
              pointerEvents: expanded() ? 'auto' : 'none',
              marginTop: expanded() ? 4 : 0,
              padding: expanded() ? 4 : 0,
              borderRadius: 6,
              overflow: 'hidden',
              backgroundColor: colors().background
            }}
          >
            <Editor
              ref={(node) => ref.set(node)}
              testID="scrollback"
              accessibilityLabel={tr('Terminal scrollback')}
              class="flex-1"
              value={text()}
              readOnly
              lineNumbers={false}
              softWrap
              activeLine={false}
              fontSize={props.fontSize}
              lineHeight={props.lineHeight}
              search={options()}
              styles={{
                content: { color: colors().foreground, backgroundColor: colors().background }
              }}
              onSelectionChange={(event) => selection.set(event.selections.at(-1))}
              onSearchChange={(event) => showMatch(event.result)}
              onHover={(event) => {
                if (props.app.prefs.device.flag('linkPreviews')) {
                  link.set(linkAt(text(), event.offset))
                }
              }}
              onHoverEnd={() => link.set('')}
            />
          </View>
          <If when={link()}>
            <LinkPreview app={props.app} url={link()} />
          </If>
        </If>
        <If when={error() || count().error}>
          <Label lines={3} size={12} ink="destructive">
            {error() || count().error}
          </Label>
        </If>
      </View>
    </>
  )
}
