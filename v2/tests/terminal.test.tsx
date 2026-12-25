import { expect, open, test } from 'nsh/test'

test('a native GTK client writes and reads its own multiplexed Linux PTY', async () => {
  const app = await open('./App.tsx', {
    network: 'live',
    width: 1440,
    height: 900
  })
  await app.waitUntil(() => !app.texts().includes('Connecting'), { timeout: 45000 })
  expect(app.texts()).toContain('PTY verified')
})
