import { expect, test } from 'nsh/test'
import { startChat } from './chat'

test('show the delivered mail, quote the body and return to its sending terminal', async () => {
  const { app, wait, press, shot } = await startChat('Codex')
  await shot('inbox')
  await wait('chat-mail')
  await wait('mail-sender-0')
  await shot('mail')
  await press('mail-more')
  await wait('chat-markdown')
  await shot('mail-full')
  await press('chat-quote')
  const quoted = () => app.value('id:chat-input') ?? ''
  await app.waitUntil(() => quoted().includes('Review complete') && quoted().includes('SUN_READY'))
  const text = quoted()
  expect(text.includes('orchestration')).toBe(false)
  await press('mail-sender-0')
  await wait('terminal')
  await press('tab-0-1')
  await wait('chat-mail')
  expect(quoted()).toBe(text)
  if (app.shows('id:chat-stop')) {
    await press('chat-stop')
    await app.waitUntil(() => !app.shows('id:chat-stop'), { timeout: 20000 })
  }
}, 65000)
