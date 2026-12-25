/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { View, computed, signal, token, effect, type Signal } from 'nsh'
import { Editor, Input, type EditorRef, type EditorSearchResult } from 'nsh/base'
import { Geist, Label, Tool } from '../ui/controls'
import { editorTokens } from './code-colors'
import { editorAppearance } from './appearance'
import { elevation } from '../ui/surfaces'
import { language } from '../panes/files'
import type { ShellProps } from '../shell/desktop'
import type { BufferModel } from './buffers'

export type FindMode = 'find' | 'replace' | null
export function Code(
  props: ShellProps & {
    doc: BufferModel
    find: Signal<FindMode>
    group: string
    wrap: boolean
    edit: () => void
  }
) {
  const { app, doc, find } = props
  const colors = editorAppearance(app)
  const syntax = computed(() =>
    colors().inverse
      ? editorTokens(doc.text(), language(doc.source.relativePath), colors().activeLine)
      : []
  )
  const ref = signal<EditorRef>()
  const query = signal('')
  const replacement = signal('')
  const sensitive = signal(false)
  const word = signal(false)
  const regex = signal(false)
  const width = signal(0)
  const avoidMatch = signal(false)
  const matches = signal<EditorSearchResult>({ count: 0 })
  const active = computed(
    () => app.dock.group() === props.group && !app.surface() && !find() && !app.documents.exiting()
  )
  const options = computed(() =>
    find()
      ? { query: query(), caseSensitive: sensitive(), wholeWord: word(), regex: regex() }
      : null
  )
  effect(() => {
    const mode = find()
    const node = ref()
    const left = Math.max(0, width() - 428)
    if (!mode || !node || matches().current == null) {
      avoidMatch.set(false)
      return
    }
    let active = true
    const timer = setTimeout(() => {
      void node
        .caretBounds()
        .then((box) => {
          if (!active || !box) {
            return
          }
          const { x, y } = box.bounds.origin
          avoidMatch.set(x >= left && y >= 0 && y < (mode === 'replace' ? 82 : 50))
        })
        .catch(() => {})
    }, 16)
    return () => {
      active = false
      clearTimeout(timer)
    }
  })
  let searched: ReturnType<typeof options> = null
  function showMatch(result: EditorSearchResult) {
    matches.set(result)
    if (result.count && result.current == null && searched !== options()) {
      searched = options()
      ref()?.run('findNext')
    }
  }
  function updateQuery(value: string) {
    const start = { line: 0, column: 0 }
    if (value) {
      ref()?.setSelections([{ anchor: start, head: start }])
    }
    query.set(value)
  }
  const focus = () => {
    find.set(null)
    ref()?.focus()
  }
  doc.onFocusRequest(focus)
  effect(() => {
    if (app.dock.group() === props.group) {
      app.activeCode.set(doc)
      return () => app.activeCode.update((current) => (current === doc ? undefined : current))
    }
  })
  const input = () => ({
    height: 26,
    minWidth: 0,
    paddingHorizontal: 7,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: token('border'),
    fontFamily: Geist,
    fontSize: 12,
    color: token('foreground'),
    backgroundColor: token('background'),
    placeholderColor: token('subtle'),
    flex: 1
  })
  effect(() => {
    const node = ref()
    const target = app.goTo()
    if (node && target?.path === doc.source.fileId) {
      const position = {
        line: Math.max(0, target.line - 1),
        column: Math.max(0, target.column - 1)
      }
      doc.line.set(position.line + 1)
      node.setSelections([{ anchor: position, head: position }])
      node.revealPosition(position, true)
      app.goTo.set(undefined)
    }
  })
  effect(() => {
    const node = ref()
    if (active() && node && !app.naming() && !app.filesSearchVisible()) {
      node.focus()
    }
  })
  return (
    <View
      class="flex-1 min-h-0"
      style={{ backgroundColor: colors().background }}
      onLayout={(e) => width.set(e.bounds.size.width)}
    >
      <Editor
        class="flex-1"
        style={{ backgroundColor: colors().background }}
        testID="editor"
        ref={(node) => ref.set(node)}
        accessibilityLabel={doc.source.relativePath}
        value={doc.text()}
        language={language(doc.source.relativePath)}
        readOnly={doc.source.readOnly}
        lineNumbers={app.prefs.device.flag('lineNumbers')}
        softWrap={props.wrap}
        activeLine
        folding
        autoClose={app.prefs.device.flag('autoClose')}
        autoIndent
        indentGuides={app.prefs.device.flag('indentGuides')}
        showWhitespaces={app.prefs.device.flag('diffShowWhitespace')}
        tabSize={app.prefs.device.size('tabSize')}
        fontSize={app.prefs.device.size('editorSize')}
        lineHeight={app.prefs.device.size('editorSize') + 5}
        search={options()}
        highlighting={!colors().inverse}
        decorations={syntax()}
        styles={colors().code}
        onFocus={props.edit}
        onChange={(e) => doc.edit(e.value)}
        onSearchChange={(e) => showMatch(e.result)}
        onSelectionChange={(event) => {
          const caret = event.selections.at(-1)?.head
          if (caret) {
            doc.line.set(caret.line + 1)
          }
        }}
      />
      <If when={find()}>
        <View
          class="bg-popover"
          style={{
            position: 'absolute',
            top: avoidMatch() ? undefined : 6,
            bottom: avoidMatch() ? 6 : undefined,
            right: 8,
            width: 420,
            maxWidth: '96%',
            zIndex: 5,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: token('border'),
            boxShadow: elevation.floating,
            padding: 6,
            gap: 4
          }}
        >
          <View class="flex-row items-center" style={{ gap: 2 }}>
            <Tool
              name={find() === 'replace' ? 'ChevronDown' : 'ChevronRight'}
              size={13}
              side={21}
              label={tr('Toggle replace')}
              testID="toggle-replace"
              disabled={doc.source.readOnly}
              onPress={() => find.set(find() === 'replace' ? 'find' : 'replace')}
            />
            <Input
              testID="find"
              autoFocus
              value={query()}
              placeholder={tr('Find')}
              style={input()}
              onChange={(e) => updateQuery(e.value)}
              onSubmit={() => ref()?.run('findNext')}
            />
            <Tool
              name="CaseSensitive"
              size={14}
              side={23}
              active={sensitive()}
              label={tr('Match case')}
              onPress={() => sensitive.update((v) => !v)}
            />
            <Tool
              name="WholeWord"
              size={14}
              side={23}
              active={word()}
              label={tr('Whole word')}
              onPress={() => word.update((v) => !v)}
            />
            <Tool
              name="Regex"
              size={14}
              side={23}
              active={regex()}
              label={tr('Regular expression')}
              onPress={() => regex.update((v) => !v)}
            />
            <View class="items-center" style={{ minWidth: 48 }}>
              <Label size={11} ink="muted-foreground">
                {matches().count ? `${(matches().current ?? 0) + 1}/${matches().count}` : '0/0'}
              </Label>
            </View>
            <Tool
              name="ArrowUp"
              size={13}
              side={23}
              label={tr('Previous match')}
              onPress={() => ref()?.run('findPrevious')}
            />
            <Tool
              name="ArrowDown"
              size={13}
              side={23}
              label={tr('Next match')}
              testID="find-next"
              onPress={() => ref()?.run('findNext')}
            />
            <Tool name="X" size={13} side={23} label={tr('Close find')} onPress={focus} />
          </View>
          <If when={find() === 'replace' && !doc.source.readOnly}>
            <View class="flex-row items-center" style={{ gap: 3, paddingLeft: 23 }}>
              <Input
                testID="replacement"
                value={replacement()}
                style={input()}
                placeholder={tr('Replace')}
                onChange={(e) => replacement.set(e.value)}
                onSubmit={() => ref()?.replace(replacement())}
              />
              <Tool
                name="Replace"
                size={14}
                label={tr('Replace')}
                testID="replace"
                onPress={() => ref()?.replace(replacement())}
              />
              <Tool
                name="ReplaceAll"
                size={14}
                label={tr('Replace all')}
                testID="replace-all"
                onPress={() => {
                  const node = ref()
                  if (node) {
                    app.run(node.replaceAll(replacement()))
                  }
                }}
              />
            </View>
          </If>
          <If when={matches().error}>
            <Label ink="destructive" size={11} lines={3}>
              {matches().error}
            </Label>
          </If>
        </View>
      </If>
    </View>
  )
}
