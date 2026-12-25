/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { terminalAppearance } from './appearance'
import { linkAt } from '../inspector/link-previews'
import { LinkPreview } from '../inspector/LinkPreview'
import { tr } from '../i18n/language'
import type { Desktop } from '../shell/desktop'
import { bind } from '../shortcuts/dispatch'
import { Clipboard, View, token, computed, effect, signal, keymap, cleanup } from 'nsh'
import { Editor, Input, type EditorRef, type EditorSearchResult, type TerminalRef } from 'nsh/base'
import { Geist, Tool, Label } from '../ui/controls'
import { errorText } from '../shell/catalog'

/** The emulator stays mounted and attached. NSH exposes its scrollback as a text snapshot. */
export function Find(props: {
  app: Desktop
  all?: boolean
  terminal: TerminalRef
  active: boolean
  close: () => void
  fontSize: number
  lineHeight: number
}) {
  const colors = terminalAppearance(props.app)
  const ref = signal<EditorRef>()
  const query = signal('')
  const focused = signal(false)
  const sensitive = signal(false)
  const regex = signal(false)
  const count = signal<EditorSearchResult>({ count: 0 })
  const text = signal('')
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
      const snapshot = await props.terminal.text()
      if (!dead) {
        selected = undefined
        link.set('')
        text.set(snapshot)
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
    <View class="absolute inset-0" style={{ zIndex: 5 }} testID="terminal-find">
      <If when={query() || props.all}>
        <View
          class="absolute inset-0"
          style={{ backgroundColor: colors().background, paddingTop: 44, paddingLeft: 4 }}
        >
          <Editor
            ref={(node) => ref.set(node)}
            testID="scrollback"
            accessibilityLabel={tr('Terminal scrollback')}
            class="flex-1"
            value={text()}
            readOnly
            lineNumbers={false}
            softWrap={false}
            activeLine={false}
            fontSize={props.fontSize}
            lineHeight={props.lineHeight}
            search={options()}
            styles={{
              content: { color: colors().foreground, backgroundColor: colors().background }
            }}
            onSearchChange={(event) => showMatch(event.result)}
            onHover={(event) => {
              if (props.app.prefs.device.flag('linkPreviews')) {
                link.set(linkAt(text(), event.offset))
              }
            }}
            onHoverEnd={() => link.set('')}
          />
          <If when={link()}>
            <View style={{ position: 'absolute', left: 8, bottom: 8, maxWidth: '90%', width: 390 }}>
              <LinkPreview app={props.app} url={link()} />
            </View>
          </If>
        </View>
      </If>
      <View
        class="bg-popover"
        style={{
          position: 'absolute',
          top: 6,
          right: 8,
          width: 370,
          maxWidth: '96%',
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 9,
          boxShadow: '0 8px 28px #00000029',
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
        <If when={error() || count().error}>
          <Label lines={3} size={12} ink="destructive">
            {error() || count().error}
          </Label>
        </If>
      </View>
    </View>
  )
}
