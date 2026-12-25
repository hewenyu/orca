import type { App } from 'nsh/test'
// oxlint-disable-next-line unicorn/prefer-node-protocol -- NSH exposes this native module under its bare name.
import { homedir } from 'os'

export function requireTestHome() {
  if (!/\/sunshine-live-[\w-]+$/.test(homedir())) {
    throw new Error('Run the integration script with a temporary Sunshine home.')
  }
}

function showsDirectory(lines: readonly string[], directory: string) {
  // A split terminal can replay a single pwd result across several visual rows.
  return lines.some((line, index) => {
    let shown = line.trimEnd()
    for (let i = index + 1; shown && shown !== directory && directory.startsWith(shown); i++) {
      const next = lines[i]?.trimEnd()
      if (!next) {
        return false
      }
      shown += next
    }
    return shown === directory
  })
}

export async function verifyTerminalPath(app: App, subdir: string, replay = false) {
  await app.waitFor('id:terminal', { timeout: 18000 })
  if (!replay) {
    await app.press('id:terminal')
    for (const key of ['p', 'w', 'd', 'Enter']) {
      await app.keyboard.press(key)
    }
  }
  const directory = `${homedir()}/${subdir}`
  await app.waitUntil(() => showsDirectory(app.texts(), directory), {
    timeout: 15000
  })
}
