import { open, test, expect } from 'nsh/test'
import { code } from './desktop'
test('confirm and pair a live NSH client', async () => {
  const { link } = await code()
  const app = await open('../../mobile/App.tsx', { network: 'live', width: 393, height: 852 })
  async function tap(id: string) {
    await app.waitFor(`id:${id}`, { timeout: 6000 })
    await app.press(`id:${id}`)
  }
  await app.waitFor('id:paste')
  await app.screenshot('phone-intro.png')
  await tap('paste')
  await app.waitFor('id:ticket')
  await app.paste('id:ticket', { text: link })
  await tap('review')
  await app.waitUntil(() => app.shows('id:confirm-host') || app.shows('id:phone-error'))
  await app.screenshot('phone-confirm.png')
  if (app.shows('id:confirm-host')) {
    await app.press('id:confirm-host')
  }
  await app.waitUntil(() => app.shows('id:phone-live') || app.shows('id:phone-error'), {
    timeout: 30000
  })
  await app.wait(800)
  await app.screenshot('phone-handshake.png')
  expect(app.shows('id:phone-live')).toBe(true)
  await tap('phone-live')
  await app.waitFor('id:find')
  await app.screenshot('phone-list.png')
  await tap('diagnostics')
  await app.waitFor('id:forget')
  await app.screenshot('phone-detail.png')
  await tap('back')
  await app.waitFor('id:find')
  await tap('back')
  await tap('tab-2')
  await app.waitFor('id:language')
  await app.screenshot('phone-settings.png')
  await tap('theme-dark')
  await app.screenshot('phone-dark.png')
}, 90000)
