import { expect, test } from 'nsh/test'
import { startChat } from './chat'

test('quote a recorded message and rewind it through the host checkpoint', async () => {
  const { app, wait, press, shot, input } = await startChat('Codex')
  const text = [
    'Respond only with SUN_READY. Do not read files or call tools.',
    '$$\nx^2+1\n$$',
    '```mermaid\nflowchart LR\n A[Read] --> B[Check]\n```',
    '```tsx\nconst active = true\n```'
  ].join('\n\n')
  const draft = () => app.value('id:chat-input')
  await app.paste('id:chat-input', { text })
  await wait('chat-model')
  await app.waitUntil(() => draft() === text)
  await press('chat-send')
  await wait('chat-user')
  await wait('chat-rewind')
  await wait('chat-mermaid')
  await wait('chat-code')
  await wait('math-copy')
  await press('chat-stop')
  await app.waitUntil(() => !app.shows('id:chat-stop'), { timeout: 20000 })
  await shot('recorded')
  await press('diagram-source')
  await input('Keep note.')
  await press('chat-quote')
  await app.waitUntil(
    () => draft()?.includes('Keep note.\n\n> Respond only with SUN_READY.') === true
  )
  const quoted = draft()
  await press('tab-0-0')
  await wait('terminal')
  await press('tab-0-1')
  await wait('chat-input')
  expect(draft()).toBe(quoted)
  await app.keyboard.press('Control+a')
  await app.keyboard.press('Backspace')
  await input('/side')
  await press('chat-suggestion-0')
  await input('Where is this?')
  expect(draft()).toBe('/side Where is this?')
  await press('chat-send')
  await app.waitUntil(() => app.texts().some((t) => t.includes('first completed reply')))
  await app.keyboard.press('Control+a')
  await app.keyboard.press('Backspace')
  await app.waitUntil(() => !draft())
  await press('chat-rewind')
  await app.waitUntil(() => !!app.menu() || app.shows('id:confirm'))
  if (app.menu()) {
    await app.chooseMenuItem('Conversation only')
  }
  await wait('confirm')
  await shot('rewind')
  await press('confirm')
  await app.waitUntil(() => draft() === text && !app.shows('id:chat-user'), { timeout: 20000 })
  await shot('restored')
}, 85000)
