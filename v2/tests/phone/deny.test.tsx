import { test, expect } from 'nsh/test'
import { paired } from './paired'
test('deny a real Claude tool request with a reason', async () => {
  const { app, tap, paste, wait, shot } = await paired()
  await tap('workspace-main')
  await tap('chats')
  await tap('new-claude')
  await wait('chat-live', 48000)
  await paste(
    'compose',
    'Use the Write tool once to create file note.txt in the current directory with exact content SUN_READY. Do not use a shell or any other tool. If permission is denied do not retry. This is an isolated local test.'
  )
  await tap('send')
  await wait('message-user', 22000)
  await app.waitUntil(
    () =>
      app.shows('id:request') ||
      (app.shows('id:message-assistant') && !app.shows('id:stop')) ||
      app.shows('id:phone-error'),
    { timeout: 360000 }
  )
  await shot('tool')
  await wait('request')
  await paste('feedback', 'Declined by the operator. Do not retry. Respond only with STOPPED.')
  await shot('feedback')
  await tap('decline')
  await app.waitUntil(() => !app.shows('id:request') || app.shows('id:phone-error'), {
    timeout: 20000
  })
  await shot('denied')
  expect(app.shows('id:phone-error')).toBe(false)
}, 415000)
