import { webAddress } from './external'

function trimLink(value: string) {
  let url = value.replace(/[.,;:!?]+$/u, '')
  if (url.length > 8192) {
    return ''
  }
  let extra = url.split(')').length - url.split('(').length
  while (url.endsWith(')') && extra-- > 0) {
    url = url.slice(0, -1)
  }
  return webAddress(url) ? url : ''
}

export function linksInMessage(text: string) {
  const links = new Set<string>()
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`\]\\]+/giu)) {
    const value = trimLink(match[0])
    if (value) {
      links.add(value)
    }
    if (links.size >= 5) {
      break
    }
  }
  return [...links]
}

export function linkAt(text: string, offset: number) {
  const start = Math.max(0, offset - 8192)
  const window = text.slice(start, offset + 8192)
  for (const match of window.matchAll(/https?:\/\/[^\s<>"'`\]\\]+/giu)) {
    const value = trimLink(match[0])
    if (match.index + start <= offset && match.index + start + value.length > offset) {
      return value
    }
  }
  return ''
}
