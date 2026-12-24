function lines(value: string) {
  return value.replace(/\r\n/g, '\n').split('\n')
}

export function normalizedMarkdown(source: string, serialized: string) {
  return lines(source).filter(Boolean).join('\n') === lines(serialized).filter(Boolean).join('\n')
}

export function applyMarkdownEdit(source: string, before: string, after: string) {
  const original = lines(source)
  const previous = lines(before)
  const next = lines(after)
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  if (
    previous.length === next.length &&
    previous.every((line, i) => !!line === !!next[i]) &&
    normalizedMarkdown(source, before)
  ) {
    const changes = next.filter(Boolean)
    let index = 0
    return original.map((line) => (line ? changes[index++] : line)).join(eol)
  }
  return next.join(eol) + (source.endsWith('\n') && !after.endsWith('\n') ? eol : '')
}
