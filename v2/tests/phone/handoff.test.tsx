import { expect, test } from 'nsh/test'
import { receive } from './receive'

test('review a saved comment before sending it to a local Codex session', async () => {
  const message = 'Respond only with SUN_READY. Do not read any files, use tools, or run commands.'
  const { desktop, press } = await receive(message)
  await press('send-saved-comment')
  await desktop.chooseMenuItem('New Codex chat')
  await desktop.waitFor('id:chat-input', { timeout: 68000 })
  await desktop.waitUntil(() => desktop.value('id:chat-input') === `src/main.ts:1\n${message}`)
  expect(desktop.shows('id:chat-user')).toBe(false)
  await desktop.screenshot('review-to-agent.png')
  await press('chat-send')
  await desktop.waitFor('id:chat-user', { timeout: 36000 })
  await desktop.waitUntil(
    () => !desktop.shows('id:chat-stop') && desktop.shows('id:chat-message'),
    { timeout: 620000 }
  )
  await desktop.screenshot('review-answered.png')
}, 775000)
