import { test, expect } from 'nsh/test'
import { paired } from './paired'
import { answerTrees } from './answer-trees'
test('answer a real Claude multiple selection', async () => {
  const { app, tap, paste, wait, shot } = await paired()
  await tap('workspace-main')
  await tap('chats')
  await tap('new-claude')
  await wait('chat-live', 48000)
  await paste(
    'compose',
    'Call AskUserQuestion twice in parallel. Use one question per tool call. In each call use header Trees, question Which trees?, multiSelect true, options Cedar (evergreen), Birch (deciduous), Pine (conifer). Do not read files, run commands or use other tools. Stop and wait for my answers.'
  )
  await tap('send')
  await wait('message-user', 22000)
  await app.waitUntil(
    () =>
      app.shows('id:request') ||
      (app.shows('id:message-assistant') && !app.shows('id:stop')) ||
      app.shows('id:phone-error'),
    { timeout: 735000 }
  )
  await shot('question')
  await wait('choice-0-0')
  await answerTrees(app, shot)
  await shot('answered')
  expect(app.shows('id:phone-error')).toBe(false)
}, 843000)
