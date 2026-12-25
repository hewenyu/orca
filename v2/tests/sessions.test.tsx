import { open, test, expect } from 'nsh/test'
import { requireTestHome } from './isolated'

test('session settings stop only the selected terminal and reopen its neighbor', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { width: 1440, height: 900, network: 'live' })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 12000 })
  const press = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const identities = () => app.texts().filter((value) => value.includes(' · #'))
  await wait('terminal')
  await press('workspace-main')
  await wait('file-README.md')
  await press('settings')
  await press('settings-page-terminal')
  await wait('session-stop-1')
  await app.waitUntil(() => identities().length === 2)
  const [neighbor, selected] = identities()
  expect(neighbor === selected).toBe(false)
  await app.screenshot('prefs-terminal-sessions.png')
  await press('settings-scrollback')
  await app.chooseMenuItem('10000')
  await app.waitUntil(() => app.texts().includes('10000'))
  await press('session-stop-1')
  await wait('confirm')
  expect(app.texts().some((text) => text.includes(selected) && text.includes('This stops'))).toBe(
    true
  )
  await press('close-surface')
  expect(identities()).toEqual([neighbor, selected])
  await press('session-stop-1')
  await press('confirm')
  await app.waitUntil(() => !app.shows('id:confirm') && !app.shows('id:session-stop-1'), {
    timeout: 10000
  })
  expect(identities()).toEqual([neighbor])
  await press('session-focus-0')
  await wait('terminal')
  await press('terminal')
  for (const key of ['p', 'w', 'd', 'Enter']) {
    await app.keyboard.press(key)
  }
  await app.waitUntil(() => app.texts().some((text) => text.includes(neighbor.split(' · #')[0])))
}, 58000)
