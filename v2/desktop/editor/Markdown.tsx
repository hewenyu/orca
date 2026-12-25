/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Scroll, View, signal, cleanup, effect } from 'nsh'
import {
  RichEditor,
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
import { uiScale } from '../settings/device'
import { editorAppearance } from './appearance'
import { codeFences, LanguageLabels } from './rich-code'
import { applyMarkdownEdit, normalizedMarkdown } from './markdown-source'
import type { ShellProps } from '../shell/desktop'
import { Action, Label, Tool, Geist, type Glyph } from '../ui/controls'
import { richBindings } from '../shortcuts/rich'
import type { BufferModel } from './buffers'

export function Markdown(
  props: ShellProps & {
    doc: BufferModel
    focus: () => void
  }
) {
  const { app, doc } = props
  const shortcuts = richBindings(app)
  const commands = new RichEditorPlugin('document-commands').captureKeys(
    shortcuts.keys,
    shortcuts.press
  )
  commands.capturing = true
  const editor = createRichEditor({
    plugins: [commands, starterKit()],
    content: doc.text(),
    format: 'markdown',
    editable: !doc.source.readOnly
  })
  const colors = editorAppearance(app)
  const scale = (size: number) => Math.round(size * uiScale())
  const code = codeFences(editor, () => colors().inset)
  doc.onFocusRequest(() => editor.focus())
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
      title: tr('Add link'),
      initial: '',
      async save(url) {
        if (!/^(?:https?:\/\/|mailto:|#|\.{1,2}\/)/i.test(url)) {
          throw new Error(tr('Enter a URL or a relative path.'))
        }
        run(setMark('link', { href: url }))
      }
    })
  const addImage = () =>
    app.open({
      kind: 'title',
      title: tr('Insert image path'),
      initial: '',
      async save(path) {
        if (!path.trim() || /[\r\n()]/.test(path)) {
          throw new Error(tr('Enter an image path.'))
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
      code.refresh()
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
      <View
        style={{
          backgroundColor: colors().background,
          height: 40,
          borderBottomWidth: 1,
          borderColor: colors().border
        }}
      >
        <Scroll horizontal scrollbar={false}>
          <View class="flex-row items-center" style={{ height: 39, gap: 6, paddingHorizontal: 15 }}>
            <Each of={actions}>
              {(item, index) => (
                <View
                  style={{
                    borderLeftWidth: [4, 7, 10, 14].includes(index()) ? 1 : 0,
                    borderColor: colors().border,
                    paddingLeft: [4, 7, 10, 14].includes(index()) ? 7 : 0
                  }}
                >
                  <Tool
                    name={item()[0]}
                    palette={colors()}
                    size={13}
                    side={28}
                    disabled={locked()}
                    testID={`format-${item()[0]}`}
                    label={tr(item()[1])}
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
            {tr('Rich editing can change unsupported Markdown syntax. Use Source to preserve it.')}
          </Label>
          <Action
            label={tr('Enable rich editing')}
            onPress={() => {
              conversion.set(false)
              editor.focus()
            }}
          />
        </View>
      </If>
      <RichEditor
        autoFocus
        contentLayer={<LanguageLabels badges={code.badges()} color={colors().muted} />}
        onContentSizeChange={code.resize}
        editor={editor}
        testID="rich-editor"
        class="flex-1"
        accessibilityLabel={doc.source.relativePath}
        styles={{
          root: { backgroundColor: colors().background },
          content: {
            fontFamily: Geist,
            fontSize: scale(14),
            lineHeight: scale(23),
            color: colors().foreground,
            paddingHorizontal: 32,
            paddingVertical: 22
          },
          nodes: {
            heading: {
              fontSize: scale(18),
              lineHeight: scale(27),
              fontWeight: 600,
              marginBottom: 10
            },
            'heading[level=1]': {
              fontSize: scale(25),
              lineHeight: scale(35),
              fontWeight: 650,
              marginBottom: 14
            },
            'heading[level=2]': {
              fontSize: scale(20),
              lineHeight: scale(30),
              fontWeight: 600,
              marginBottom: 12
            },
            'heading[level=3]': {
              fontSize: scale(17),
              lineHeight: scale(26),
              fontWeight: 600,
              marginBottom: 10
            },
            paragraph: { marginBottom: 10 },
            codeBlock: {
              fontFamily: 'monospace',
              fontSize: scale(13),
              color: colors().foreground,
              backgroundColor: colors().inset,
              lineHeight: scale(20),
              paddingTop: scale(27),
              paddingHorizontal: 13,
              paddingBottom: 12,
              marginBottom: 12,
              borderRadius: 9,
              borderWidth: 1,
              borderColor: colors().border
            },
            blockquote: {
              borderLeftWidth: 3,
              borderColor: colors().muted,
              paddingHorizontal: 14,
              paddingTop: 9,
              marginBottom: 12,
              backgroundColor: colors().quote,
              color: colors().muted,
              borderRadius: 4
            }
          },
          listMarker: { color: colors().muted },
          marks: {
            bold: { fontWeight: 700 },
            italic: { fontStyle: 'italic' },
            strike: { textDecorationLine: 'line-through' },
            link: { color: colors().link, textDecorationLine: 'underline' },
            code: { fontFamily: 'monospace', fontSize: scale(13), backgroundColor: colors().inset }
          },
          caret: { backgroundColor: colors().foreground }
        }}
        onFocus={props.focus}
        onChange={() => {
          code.refresh()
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
