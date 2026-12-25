import type { App } from 'nsh/test'
// oxlint-disable-next-line unicorn/prefer-node-protocol -- NSH exposes this native module under its bare name.
import { homedir } from 'os'

export function requireTestHome() {
  if (!/\/sunshine-live-[\w-]+$/.test(homedir())) {
    throw new Error('Run the integration script with a temporary Sunshine home.')
  }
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
  await app.waitUntil(() => app.texts().some((line) => line.trim() === directory), {
    timeout: 15000
  })
}
