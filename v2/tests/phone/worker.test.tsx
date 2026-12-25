import { test, expect } from 'nsh/test'
import { paired } from './paired'
test('answer the worker from a real Claude leader chat', async () => {
  const { app, tap, paste, wait, shot } = await paired()
  await tap('workspace-main')
  await tap('chats')
  await tap('new-claude')
  await wait('chat-live', 48000)
  await paste(
    'compose',
    'Reply only with READY. Do not read or write files, call tools or run commands.'
  )
  await tap('send')
  await wait('message-user', 25000)
  await app.waitUntil(() => app.shows('id:worker-prompt') || app.shows('id:phone-error'), {
    timeout: 1300000
  })
  await shot('worker-request')
  await wait('worker-deny')
  await tap('worker-deny')
  await app.waitUntil(() => !app.shows('id:worker-prompt') || app.shows('id:phone-error'), {
    timeout: 32000
  })
  await shot('worker-declined')
  expect(app.shows('id:phone-error')).toBe(false)
}, 1390000)
