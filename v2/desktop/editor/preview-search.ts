import type { TextViewBlock, TextViewDocument, TextViewInline } from 'nsh/base'
import { TextView } from 'nsh/base'
import { codeTokens } from './code-colors'

export function outline(document: TextViewDocument) {
  return document.blocks.flatMap((block, index) =>
    block.type === 'heading'
      ? [{ index, level: block.level, title: TextView.plainText({ blocks: [block] }).trim() }]
      : []
  )
}

function previewCode(value: string, language: string, surface: string) {
  const runs: TextViewInline[] = []
  let offset = 0
  for (const { from, to, color } of codeTokens(value, language, surface)) {
    if (from > offset) {
      runs.push({ type: 'text', text: value.slice(offset, from) })
    }
    const text = value.slice(from, to)
    runs.push({
      type: 'custom',
      name: 'syntax',
      text,
      attributes: { color },
      content: [{ type: 'text', text }]
    })
    offset = to
  }
  if (offset < value.length) {
    runs.push({ type: 'text', text: value.slice(offset) })
  }
  return runs
}

export function findInPreview(
  document: TextViewDocument,
  query: string,
  selected: number,
  inverseSurface?: string
) {
  const hits: number[] = []
  if (!query && !inverseSurface) {
    return { document, hits }
  }
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  let owner = 0
  function text(value: string, code = false): TextViewInline[] {
    const piece = (value: string): TextViewInline =>
      code ? { type: 'code', code: value } : { type: 'text', text: value }
    if (!query) {
      return [piece(value)]
    }
    const runs: TextViewInline[] = []
    let offset = 0
    for (const match of value.matchAll(pattern)) {
      if (hits.length >= 10000) {
        break
      }
      if (match.index > offset) {
        runs.push(piece(value.slice(offset, match.index)))
      }
      const hit = piece(match[0])
      runs.push(
        hits.length === selected
          ? {
              type: 'custom',
              name: 'currentMatch',
              text: match[0],
              attributes: { font: code ? 'mono' : 'ui' },
              content: [{ type: 'underline', content: [{ type: 'strong', content: [hit] }] }]
            }
          : { type: 'highlight', content: [hit] }
      )
      hits.push(owner)
      offset = match.index + match[0].length
    }
    if (offset < value.length) {
      runs.push(piece(value.slice(offset)))
    }
    return runs
  }
  function inline(nodes: TextViewInline[]): TextViewInline[] {
    return nodes.flatMap((node): TextViewInline[] => {
      if (node.type === 'text') {
        return text(node.text)
      }
      if (node.type === 'code') {
        const before = hits.length
        const result = text(node.code, true)
        return hits.length === before ? [node] : result
      }
      if ('content' in node && node.content) {
        return [{ ...node, content: inline(node.content) }]
      }
      return [node]
    })
  }
  function render(block: TextViewBlock): TextViewBlock {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        return { ...block, content: inline(block.content) }
      case 'blockquote':
        return { ...block, children: block.children.map(render) }
      case 'list':
        return {
          ...block,
          items: block.items.map((item) => ({ ...item, children: item.children.map(render) }))
        }
      case 'details': {
        const before = hits.length
        const summary = inline(block.summary)
        const children = block.children.map(render)
        return { ...block, summary, children, open: block.open || hits.length > before }
      }
      case 'table': {
        const cells = (row: typeof block.head) =>
          row.map((cell) => ({ ...cell, content: inline(cell.content) }))
        return { ...block, head: cells(block.head), rows: block.rows?.map(cells) }
      }
      case 'codeBlock': {
        const before = hits.length
        const content = text(block.code, true)
        if (!inverseSurface) {
          return hits.length === before ? block : { ...block, content }
        }
        return {
          ...block,
          language: undefined,
          content:
            hits.length === before
              ? previewCode(block.code, block.language ?? '', inverseSurface)
              : content
        }
      }
      case 'custom':
      case 'rule':
      case 'math':
        return block
    }
  }
  const blocks = document.blocks.map((block, index) => {
    owner = index
    return render(block)
  })
  const footnotes = document.footnotes?.map((note) => ({
    ...note,
    children: note.children.map(render)
  }))
  return { document: { blocks, footnotes }, hits }
}
