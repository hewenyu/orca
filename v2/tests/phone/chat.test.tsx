import { test, expect } from 'nsh/test'
import { paired } from './paired'
test('send to a local native agent on the paired computer', async () => {
  const { app, tap, paste, wait, shot } = await paired()
  await tap('workspace-main')
  await tap('chats')
  await app.wait(500)
  await shot('chat-list')
  await tap('new-codex')
  await app.waitUntil(() => app.shows('id:chat-live') || app.shows('id:phone-error'), {
    timeout: 50000
  })
  await shot('chat-start')
  await wait('chat-live')
  await paste(
    'compose',
    'Respond only with SUN_READY. Do not read any files, use tools, or run commands.'
  )
  await tap('send')
  await app.waitUntil(() => app.shows('id:message-user') || app.shows('id:phone-error'), {
    timeout: 28000
  })
  await shot('chat-ask')
  await wait('message-user')
  await app.waitUntil(
    () =>
      (app.shows('id:message-assistant') && !app.shows('id:stop')) || app.shows('id:phone-error'),
    { timeout: 300000 }
  )
  await shot('chat-done')
  expect(app.shows('id:phone-error')).toBe(false)
  await tap('back')
  await tap('chat-0')
  await wait('message-assistant')
  await shot('chat-return')
}, 420000)
