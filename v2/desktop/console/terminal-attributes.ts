import type { TerminalColors } from './terminal-colors'

function colorLength(mode: string) {
  return mode === '5' ? 3 : mode === '2' ? 5 : 0
}

export function terminalAttributes(colors: TerminalColors) {
  let bold = false
  let indexed = -1
  let explicit = colors.normal
  let fill = ''
  let drawn = colors.normal

  function reset() {
    bold = false
    indexed = -1
    explicit = colors.normal
    fill = ''
    drawn = colors.normal
  }

  function paint(input: string) {
    const body = input.slice(2, -1)
    if (input.length > 512 || !/^[0-9:;]*$/u.test(body)) {
      return input
    }
    const params = body.split(';')
    const out: string[] = []
    let force = false
    for (let i = 0; i < params.length; i++) {
      const raw = params[i]
      const split = raw.includes(':') ? raw.split(':') : undefined
      const code = Number(split?.[0] ?? raw)
      if (code === 38 || code === 48 || code === 58) {
        const tuple = split ?? params.slice(i, i + 5)
        const size = colorLength(tuple[1])
        if (!size || tuple.length < size) {
          out.push(...params.slice(i))
          break
        }
        const index = Number(tuple[2])
        const ansi = tuple[1] === '5' && index >= 0 && index < 16
        const color = split ? raw : tuple.slice(0, size).join(';')
        if (code === 38) {
          indexed = -1
          explicit = ansi ? colors.ink[index] : color
          force = true
        } else if (code === 48) {
          fill = ansi ? colors.fill[index] : color
          out.push(fill)
        } else {
          out.push(color)
        }
        if (!split) {
          i += size - 1
        }
      } else if (code === 0 || code === 39) {
        if (code === 0) {
          out.push('0')
          reset()
        } else {
          explicit = colors.normal
          indexed = -1
        }
        force = true
      } else if (code === 49) {
        fill = ''
        out.push(raw)
      } else if (code === 1 || code === 22) {
        bold = code === 1
        if (colors.bright && indexed >= 0 && indexed < 8) {
          force = true
        }
        out.push(raw)
      } else if ((code >= 30 && code < 38) || (code >= 90 && code < 98)) {
        indexed = code >= 90 ? code - 90 + 8 : code - 30
        force = true
      } else if ((code >= 40 && code < 48) || (code >= 100 && code < 108)) {
        fill = colors.fill[code >= 100 ? code - 100 + 8 : code - 40]
        out.push(fill)
      } else {
        out.push(raw)
      }
    }
    const active = colors.bright && bold && indexed >= 0 && indexed < 8 ? indexed + 8 : indexed
    const ink = active >= 0 ? colors.ink[active] : explicit
    const foreground = colors.correct(ink, fill)
    if (force || foreground !== drawn) {
      out.push(foreground)
      drawn = foreground
    }
    return out.length ? `\x1b[${out.join(';')}m` : ''
  }
  return { paint, reset }
}
