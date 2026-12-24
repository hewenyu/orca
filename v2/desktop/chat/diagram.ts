import { render, forgetTextWidths } from 'pele'

const palette = {
  light: {
    _bg: '#ffffff',
    _fg: '#171717',
    _m: '#696969',
    _l: '#757575',
    _s: '#f5f5f5',
    _a: '#e8e8e8',
    _b: '#939393',
    _c: '#2563eb'
  },
  dark: {
    _bg: '#0a0a0a',
    _fg: '#f0f0f0',
    _m: '#adadad',
    _l: '#ababab',
    _s: '#202020',
    _a: '#303030',
    _b: '#797979',
    _c: '#7aa2ff'
  }
}
function paint(markup: string, dark: boolean) {
  const variables: Record<string, string> = {
    ...palette[dark ? 'dark' : 'light'],
    _fm: 'monospace',
    _r: '4px'
  }
  // usvg on GTK cannot resolve CSS custom properties. Keep labels literal.
  return markup.replace(/<[^>]+>/g, (tag) =>
    tag
      .replace(/^(<svg\s[^>]*?)style="[^"]*"/u, '$1font-family="sans-serif" font-size="13"')
      .replace(
        /var\(--([\w-]+)(?:,([^()]*))?\)/gu,
        (_, key: string, value?: string) => variables[key] ?? value ?? variables._fg
      )
  )
}

export function mermaid(source: string, dark: boolean) {
  if (!source.trim() || source.length > 24000) {
    return
  }
  try {
    const result = render(source, {
      links: false,
      images: false,
      maxWidth: 720,
      maxEdges: 240,
      limit: 24000,
      outputLimit: 550000,
      fontSize: 13,
      monospace: ['files', 'members', 'messages']
    })
    const { width, height, svg } = result
    if (
      !(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 6800000) ||
      svg.length > 550000
    ) {
      return
    }
    if (
      /<\s*(?:!|\?|script|a\b|foreignObject|image|use\b|iframe|object|style|animate|set\b)|\s(?:on\w+|(?:xlink:)?href|src)\s*=|@import|url\(\s*(?!#)/iu.test(
        svg
      )
    ) {
      return
    }
    return {
      uri: `data:image/svg+xml,${encodeURIComponent(paint(svg, dark))}`,
      width: Math.ceil(width),
      height: Math.ceil(height)
    }
  } catch {
    return undefined
  } finally {
    forgetTextWidths()
  }
}
