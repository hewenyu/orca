import { contrastRatio } from '../../src/shared/color/rgba-contrast.ts'
import { validateTerminalViewAttributes } from '../../src/shared/terminal/protocol/queries/terminal-view-attributes.ts'
import { terminalPaint } from '../desktop/console/terminal-sgr.ts'
import { channels, terminalColors, terminalNames } from '../desktop/console/terminal-colors.ts'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

function verifyColors() {
  const c = '\x1b['
  for (const name of terminalNames) {
    const colors = terminalColors(name, 1, true)
    const look = terminalColors(name, 4.5, true)
    assert.ok(
      validateTerminalViewAttributes({
        foreground: channels(look.foreground),
        background: channels(look.background),
        cursor: channels(look.cursor),
        ansi: look.ansi,
        colorSchemeMode: look.light ? 'light' : 'dark',
        cursorStyle: 'block',
        cursorBlink: false
      })
    )
    for (const fill of ['48;2;75;78;84', '48;5;231', '48;5;16']) {
      const surface = fill.startsWith('48;2;')
        ? [75, 78, 84]
        : look.ansi[Number(fill.split(';').pop())]
      const adjusted = look.correct(look.normal, fill)
      assert.ok(
        contrastRatio([...adjusted.split(';').slice(-3).map(Number), 1], [...surface, 1]) >= 4.48
      )
      const change = look.normal !== adjusted
      const frame = `${c}${fill}mB${c}49mF`
      const output = `${c}${look.normal}m${c}${fill}${change ? `;${adjusted}` : ''}mB${c}49${change ? `;${look.normal}` : ''}mF`
      const screen = terminalPaint(look)
      assert.equal([...frame].map((byte) => screen.write(byte)).join(''), output)
    }
    const opaque = '\x1b]2;window \x1b[31m title\x07\x1bPtest\x1b[0m\x07xyz\x1b\\'
    const input = `${opaque}\x1b[?2004h${c}31mRED${c}1mB${c}22mR${c}44mB${c}38;2;0;31;200mPink${c}48;5;125mP${c}m尾`
    const expected = `${c + colors.normal}m${opaque}\x1b[?2004h${c}${colors.ink[1]}mRED${c}1;${colors.ink[9]}mB${c}22;${colors.ink[1]}mR${c}${colors.fill[4]}mB${c}38;2;0;31;200mPink${c}48;5;125mP${c}0;${colors.normal}m尾`
    for (let i = 0; i <= input.length; i++) {
      const paint = terminalPaint(colors)
      assert.equal(paint.write(input.slice(0, i)) + paint.write(input.slice(i)), expected)
    }
    const target = terminalPaint(colors)
    assert.equal([...input].map((ch) => target.write(ch)).join(''), expected)
    target.reset()
    assert.equal(target.write('ok'), `${c + colors.normal}mok`)
  }
  console.log(
    'PASS',
    terminalNames.length,
    'palettes, every split and per-character streaming, opaque controls, bold, truecolor, indexed and reset'
  )
}

export function terminalProfile(client, path) {
  verifyColors()
  return {
    async verify() {
      const { settings } = await client.call('settings.get')
      assert.equal(settings.desktopShell.path, '')
      assert.equal(settings.desktopShell.args, null)
      assert.equal(settings.terminalThemeLight, 'Solarized Light')
      assert.equal(settings.terminalThemeDark, 'Dracula')
      const tree = (await client.call('worktree.list')).worktrees.find((row) => row.path === path)
      const { terminals } = await client.call('terminal.list', { worktree: `id:${tree.id}` })
      const screen = async (terminal) =>
        (await client.call('terminal.read', { terminal, screen: true })).terminal.tail.join('\n')
      const rows = await Promise.all(
        terminals
          .filter((t) => t.ptyId)
          .map(async (t) => ({ handle: t.handle, text: await screen(t.handle) }))
      )
      const target = rows.find((row) => row.text.includes('bash-') && row.text.includes(path))
      assert.ok(target, 'Shell started from the desktop should still be available')
      await client.call('terminal.send', {
        terminal: target.handle,
        text: "tr '\\0' ' ' < /proc/$$/cmdline; echo",
        enter: true
      })
      for (let attempt = 0; attempt < 60; attempt++) {
        if ((await screen(target.handle)).includes('/bin/bash --noprofile --norc')) {
          console.log(
            'PASS Bash received the saved arguments, restoring defaults preserved the process and both themes persisted'
          )
          return
        }
        await delay(100)
      }
      assert.fail('The command line must include the exact custom arguments')
    }
  }
}
