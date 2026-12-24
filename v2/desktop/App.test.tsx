import { expect, open, test } from 'nsh/test'

test('connects to the live daemon and receives an agent status snapshot', async () => {
  const app = await open('./App.tsx', { network: 'live' })
  await app.waitUntil(() => app.texts().some((t) => t === 'Connected' || t === 'Disconnected'), {
    timeout: 15000
  })
  expect(app.texts()).toContain('Connected')
})
