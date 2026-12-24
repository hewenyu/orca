import { expect, open, test } from 'nsh/test'

test('GTK automatically reconnects when its headless host exits', async () => {
  const app = await open('../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  const pid = () =>
    app
      .texts()
      .find((text) => text.startsWith('PID '))
      ?.split(' ')[1]
  await app.waitUntil(() => !!pid() && app.texts().includes('Connected'), { timeout: 20000 })
  const original = pid()
  await app.screenshot('sunshine-connected.png')
  await app.waitUntil(() => !!pid() && pid() !== original && app.texts().includes('Connected'), {
    timeout: 30000
  })
  expect(app.texts()).toContain('Connected')
  await app.screenshot('sunshine-reconnected.png')
})
