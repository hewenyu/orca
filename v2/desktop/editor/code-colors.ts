import { token } from 'nsh'
import type { EditorDecoration } from 'nsh/base'
import { readable } from '../ui/surfaces'

export function codeTokens(text: string, language: string, surface: string, limit = 8000) {
  const spans: { from: number; to: number; color: string }[] = []
  if (
    !text ||
    !language ||
    text.length > 512000 ||
    ['plaintext', 'text', 'txt', 'markdown', 'md'].includes(language)
  ) {
    return spans
  }
  const pattern =
    /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|#[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$))|\b(\d+(?:\.\d+)?|true|false|null|None|False|True)\b|\b(?:async|await|break|case|class|const|continue|def|default|else|enum|export|fn|for|from|function|if|import|in|interface|let|match|new|of|print|pub|return|struct|switch|throw|try|type|use|var|while|yield)\b/g
  const palette = [
    token('muted-foreground'),
    token('positive'),
    token('file-markup'),
    token('file-script')
  ].map((color) => readable(color, surface))

  for (const match of text.matchAll(pattern)) {
    const color = palette[match[1] ? 0 : match[2] ? 1 : match[3] ? 2 : 3]
    spans.push({ from: match.index, to: match.index + match[0].length, color })
    if (spans.length >= limit) {
      break
    }
  }
  return spans
}

export function editorTokens(text: string, language: string, surface: string): EditorDecoration[] {
  let line = 0
  let start = 0
  let newline = text.indexOf('\n')
  function position(offset: number) {
    while (newline >= 0 && newline < offset) {
      line++
      start = newline + 1
      newline = text.indexOf('\n', start)
    }
    return { line, column: offset - start }
  }
  return codeTokens(text, language, surface).map(({ from, to, color }) => ({
    range: { start: position(from), end: position(to) },
    class: `text-[${color}]`
  }))
}
