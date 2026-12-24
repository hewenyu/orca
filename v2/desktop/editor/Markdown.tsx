/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Scroll, View, signal, cleanup, effect, token } from 'nsh'
import {
  RichEditor,
  TextView,
  createRichEditor,
  RichEditorPlugin,
  starterKit,
  setBlockType,
  toggleMark,
  toggleList,
  toggleWrap,
  setMark,
  undo,
  redo,
  type RichCommand
} from 'nsh/base'
import { applyMarkdownEdit, normalizedMarkdown } from './markdown-source'
import type { ShellProps } from '../shell/desktop'
import { Action, Label, Tool, Geist, type Glyph } from '../ui/controls'
import { requestCloseTab } from '../panes/close'
import type { BufferModel } from './buffers'

export function Markdown(
  props: ShellProps & {
    doc: BufferModel
    tabId: string
    focus: () => void
    search: (mode: 'find' | 'replace') => void
  }
) {
  const { app, doc } = props
  const commands = new RichEditorPlugin('document-commands').captureKeys(
    ['Mod-s', 'Mod-f', 'Mod-h', 'Mod-w'],
    (key) => {
      if (app.surface() || app.documents.exiting()) {
        return
      }
      if (key === 'Mod-s') {
        app.run(doc.save(app))
      }
      if (key === 'Mod-f') {
        props.search('find')
      }
      if (key === 'Mod-h' && !doc.source.readOnly) {
        props.search('replace')
      }
      if (key === 'Mod-w') {
        requestCloseTab(app, props.tabId)
      }
    }
  )
  commands.capturing = true
  const editor = createRichEditor({
    plugins: [commands, starterKit()],
    content: doc.text(),
    format: 'markdown',
    editable: !doc.source.readOnly
  })
  let current = editor.getMarkdown()
  let mirror = doc.text()
  const conversion = signal(!doc.source.readOnly && !normalizedMarkdown(mirror, current))
  const locked = () => !!doc.source.readOnly || conversion()
  effect(() => editor.setEditable(!locked()))
  function run(command: RichCommand) {
    if (!locked()) {
      editor.run(command)
      editor.focus()
    }
  }
  const link = () =>
    app.open({
      kind: 'title',
      title: 'Add link',
      initial: '',
      async save(url) {
        if (!/^(?:https?:\/\/|mailto:|#|\.{1,2}\/)/i.test(url)) {
          throw new Error('Enter a URL or a relative path.')
        }
        run(setMark('link', { href: url }))
      }
    })
  const addImage = () =>
    app.open({
      kind: 'title',
      title: 'Insert image path',
      initial: '',
      async save(path) {
        if (!path.trim() || /[\r\n()]/.test(path)) {
          throw new Error('Enter an image path.')
        }
        editor.insertContent(`![](${path})`, 'markdown')
      }
    })
  const actions: [Glyph, string, () => void][] = [
    ['Pilcrow', 'Paragraph', () => run(setBlockType('paragraph'))],
    ['Heading1', 'Heading 1', () => run(setBlockType('heading', { level: 1 }))],
    ['Heading2', 'Heading 2', () => run(setBlockType('heading', { level: 2 }))],
    ['Heading3', 'Heading 3', () => run(setBlockType('heading', { level: 3 }))],
    ['Bold', 'Bold', () => run(toggleMark('bold'))],
    ['Italic', 'Italic', () => run(toggleMark('italic'))],
    ['Strikethrough', 'Strikethrough', () => run(toggleMark('strike'))],
    ['List', 'Bullet list', () => run(toggleList('bulletList', 'listItem'))],
    ['ListOrdered', 'Numbered list', () => run(toggleList('orderedList', 'listItem'))],
    ['ListTodo', 'Task list', () => run(toggleList('taskList', 'taskItem'))],
    ['Quote', 'Quote', () => run(toggleWrap('blockquote'))],
    ['Link', 'Add link', link],
    ['Image', 'Insert image', addImage],
    ['Code', 'Inline code', () => run(toggleMark('code'))],
    ['Undo2', 'Undo', () => run(undo())],
    ['Redo2', 'Redo', () => run(redo())]
  ]
  effect(() => {
    const text = doc.text()
    if (text !== mirror) {
      mirror = text
      editor.setContent(text, 'markdown')
      current = editor.getMarkdown()
      conversion.set(!doc.source.readOnly && !normalizedMarkdown(mirror, current))
    }
  })
  cleanup(() => {
    editor.dispose()
    commands.dispose()
  })
  return (
    <View class="flex-1 min-h-0">
      <View style={{ height: 40, borderBottomWidth: 1, borderColor: token('border') }}>
        <Scroll horizontal scrollbar={false}>
          <View class="flex-row items-center" style={{ height: 39, gap: 6, paddingHorizontal: 15 }}>
            <Each of={actions}>
              {(item, index) => (
                <View
                  style={{
                    borderLeftWidth: [4, 7, 10, 14].includes(index()) ? 1 : 0,
                    borderColor: token('border'),
                    paddingLeft: [4, 7, 10, 14].includes(index()) ? 7 : 0
                  }}
                >
                  <Tool
                    name={item()[0]}
                    size={13}
                    side={28}
                    disabled={locked()}
                    testID={`format-${item()[0]}`}
                    label={item()[1]}
                    onPress={() => item()[2]()}
                  />
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </View>
      <If when={conversion()}>
        <View class="flex-row bg-panel items-center gap-2" style={{ padding: 8 }}>
          <Label grow lines={3} size={12}>
            Rich editing can change unsupported Markdown syntax. Use Source to preserve it.
          </Label>
          <Action
            label="Enable rich editing"
            onPress={() => {
              conversion.set(false)
              editor.focus()
            }}
          />
        </View>
      </If>
      <RichEditor
        autoFocus
        editor={editor}
        testID="rich-editor"
        class="flex-1"
        accessibilityLabel={doc.source.relativePath}
        styles={{
          root: { backgroundColor: token('background') },
          content: {
            fontFamily: Geist,
            fontSize: 14,
            lineHeight: 23,
            color: token('foreground'),
            paddingHorizontal: 32,
            paddingVertical: 22
          },
          nodes: {
            heading: { fontSize: 18, lineHeight: 27, fontWeight: 600, marginBottom: 10 },
            'heading[level=1]': { fontSize: 25, lineHeight: 35, fontWeight: 650, marginBottom: 14 },
            'heading[level=2]': { fontSize: 20, lineHeight: 30, fontWeight: 600, marginBottom: 12 },
            'heading[level=3]': { fontSize: 17, lineHeight: 26, fontWeight: 600, marginBottom: 10 },
            paragraph: { marginBottom: 10 },
            codeBlock: {
              fontFamily: 'monospace',
              fontSize: 13,
              backgroundColor: token('muted'),
              padding: 10,
              borderRadius: 6
            },
            blockquote: { borderLeftWidth: 3, borderColor: token('border'), paddingLeft: 12 }
          },
          marks: {
            bold: { fontWeight: 700 },
            italic: { fontStyle: 'italic' },
            strike: { textDecorationLine: 'line-through' },
            link: { color: token('focus'), textDecorationLine: 'underline' },
            code: { fontFamily: 'monospace', fontSize: 13, backgroundColor: token('muted') }
          },
          caret: { backgroundColor: token('foreground') }
        }}
        onFocus={props.focus}
        onChange={() => {
          const next = editor.getMarkdown()
          if (locked() || next === current) {
            return
          }
          mirror = applyMarkdownEdit(mirror, current, next)
          current = next
          doc.edit(mirror)
        }}
      />
    </View>
  )
}

export function MarkdownPreview(props: { value: string }) {
  return (
    <Scroll
      class="flex-1"
      style={{ paddingHorizontal: 32, paddingVertical: 22 }}
      testID="markdown-preview"
    >
      <TextView
        markdown={props.value}
        selectable
        options={{ math: true, html: false, alerts: true }}
        styles={{
          root: { fontFamily: Geist, fontSize: 14, lineHeight: 23, color: token('foreground') },
          heading1: { fontSize: 25, fontWeight: 650, lineHeight: 35 },
          heading2: { fontSize: 20, fontWeight: 600, lineHeight: 30 },
          heading3: { fontSize: 17, fontWeight: 600, lineHeight: 25 },
          paragraph: { lineHeight: 23, marginBottom: 10 }
        }}
      />
    </Scroll>
  )
}
