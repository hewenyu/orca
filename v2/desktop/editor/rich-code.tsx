/* oxlint-disable react/jsx-no-undef -- NSH supplies Each. */
import { View, signal, effect } from 'nsh'
import type { RichEditorSession, RichNodeJSON, RichDecoration } from 'nsh/base'
import { Label } from '../ui/controls'
import { record } from '../shell/records'
import { codeTokens } from './code-colors'

type Fence = { pos: number; language: string; text: string }
type Badge = { top: number; left: number; language: string }

function fences(doc: RichNodeJSON) {
  const blocks: Fence[] = []
  function visit(node: RichNodeJSON, pos: number) {
    if (node.type === 'text') {
      return node.text?.length ?? 0
    }
    if (node.type === 'codeBlock') {
      const language = node.attrs?.language
      blocks.push({
        pos,
        language: typeof language === 'string' && language ? language : 'text',
        text: node.content?.map((n) => n.text ?? '').join('') ?? ''
      })
    }
    if (!node.content && !['paragraph', 'heading', 'codeBlock'].includes(node.type)) {
      return 1
    }
    let size = 1
    for (const child of node.content ?? []) {
      size += visit(child, pos + size)
    }
    return size + 1
  }
  visit(doc, -1)
  return blocks
}

function colors(blocks: Fence[], surface: string) {
  const result: RichDecoration[] = []
  for (const { pos, text, language } of blocks) {
    for (const { from, to, color } of codeTokens(text, language, surface, 8000 - result.length)) {
      result.push({
        kind: 'inline',
        from: pos + 1 + from,
        to: pos + 1 + to,
        attrs: { class: `text-[${color}]`, style: { color } }
      })
    }
    if (result.length >= 8000) {
      break
    }
  }
  return result
}

export function codeFences(editor: RichEditorSession, surface: () => string) {
  const blocks = signal<Fence[]>([])
  const badges = signal<Badge[]>([])
  const layout = signal(0)
  function refresh() {
    blocks.set(fences(editor.doc))
  }
  effect(() => editor.setDecorations('document-commands', colors(blocks(), surface())))
  effect(() => {
    const rows = blocks()
    layout()
    const timer = setTimeout(() => {
      badges.set(
        rows.flatMap((block) => {
          const rect = editor.nodeRect(block.pos)
          if (!record(rect) || typeof rect.y !== 'number' || typeof rect.x !== 'number') {
            return []
          }
          return { top: rect.y + 5, left: rect.x + 12, language: block.language }
        })
      )
    }, 16)
    return () => clearTimeout(timer)
  })
  refresh()
  return { refresh, resize: () => layout.update((n) => n + 1), badges }
}

export function LanguageLabels(props: { badges: Badge[]; color: string }) {
  return (
    <Each of={props.badges}>
      {(badge) => (
        <View
          style={{
            position: 'absolute',
            left: badge().left,
            top: badge().top,
            pointerEvents: 'none'
          }}
        >
          <Label mono weight={600} color={props.color} size={11}>
            {badge().language}
          </Label>
        </View>
      )}
    </Each>
  )
}
