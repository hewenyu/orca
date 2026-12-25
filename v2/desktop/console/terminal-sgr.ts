import { terminalAttributes } from './terminal-attributes'
import {
  classifyTerminalEscapeIntroducer,
  findTerminalEscapeSequenceEnd
} from '../../../src/shared/terminal/protocol/escape/terminal-escape-introducer'
import type { TerminalColors } from './terminal-colors'

const esc = '\x1b'
const sequence = (body: string) => `${esc}[${body}m`

// NSH 0.6.1 uses a fixed ANSI palette. Expand only painted SGR colors at the final display boundary.
export function terminalPaint(colors: TerminalColors) {
  let tail = ''
  let payload: 'osc' | 'string' | undefined
  const attributes = terminalAttributes(colors)
  let initial = true

  function reset() {
    tail = ''
    payload = undefined
    attributes.reset()
    initial = true
  }

  function write(data: string) {
    const text = tail + data
    tail = ''
    let out = initial ? sequence(colors.normal) : ''
    initial = false
    let index = 0
    if (payload) {
      const terminator = text.indexOf(`${esc}\\`)
      const bell = payload === 'osc' ? text.indexOf('\x07') : -1
      const end =
        bell >= 0 && (terminator === -1 || bell < terminator)
          ? bell
          : terminator === -1
            ? -1
            : terminator + 1
      if (end === -1) {
        if (text.endsWith(esc)) {
          tail = esc
          return out + text.slice(0, -1)
        }
        return out + text
      }
      out += text.slice(0, end + 1)
      index = end + 1
      payload = undefined
    }
    while (index < text.length) {
      const start = text.indexOf(esc, index)
      if (start === -1) {
        return out + text.slice(index)
      }
      out += text.slice(index, start)
      if (start + 1 === text.length) {
        tail = esc
        break
      }
      const type = classifyTerminalEscapeIntroducer(text.charCodeAt(start + 1))
      const end = findTerminalEscapeSequenceEnd(text, start, type)
      if (end === -1) {
        if (type === 'string' || type === 'osc') {
          payload = type
          tail = text.endsWith(esc) ? esc : ''
          out += text.slice(start, text.length - tail.length)
        } else if (text.length - start <= 512) {
          tail = text.slice(start)
        } else {
          out += text.slice(start)
        }
        break
      }
      const control = text.slice(start, end + 1)
      if (type === 'csi' && control.endsWith('m')) {
        out += attributes.paint(control)
      } else if (control === `${esc}c`) {
        reset()
        initial = false
        out += control + sequence(colors.normal)
      } else {
        out += control
      }
      index = end + 1
    }
    return out
  }
  return { write, reset }
}
