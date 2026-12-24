import { test } from 'nsh/test'
import { startChat } from './chat'

test('reorder follow-ups and stop a live Codex app-server turn', async () => {
  const { app, wait, press, shot, input } = await startChat('Codex')
  await input('Respond only with SUN_READY. Do not read files or call tools.')
  await press('chat-send')
  await wait('chat-user')
  await wait('chat-stop')
  const next = 'Reply only with NEXT.'
  const other = 'Reply only with OTHER.'
  await input(next)
  await press('chat-send')
  await wait('queue-row-0')
  await input(other)
  await press('chat-send')
  await wait('queue-row-1')
  await shot('inflight')
  await press('queue-up-1')
  await app.waitUntil(
    () => app.texts().includes(other) && app.texts().indexOf(other) < app.texts().indexOf(next)
  )
  await press('chat-stop')
  await app.waitUntil(() => !app.shows('id:chat-stop'), { timeout: 20000 })
  await wait('queue-resume')
  await wait('queue-row-1')
  await shot('paused')
}, 52000)
