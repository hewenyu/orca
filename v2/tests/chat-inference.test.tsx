import { test } from 'nsh/test'
import { startChat } from './chat'

for (const agent of ['Codex', 'Claude', 'Antigravity'] as const) {
  test(`${agent.toLowerCase()} replies through a local model`, async () => {
    const { app, wait, press, shot, input } = await startChat(agent)
    const prompt = 'Respond only with SUN_READY. Do not read any files, use tools, or run commands.'
    const draft = () => app.value('id:chat-input')
    await input(prompt)
    await app.waitUntil(() => draft() === prompt)
    await press('chat-send')
    await wait('chat-user')
    await shot('ask')
    try {
      await app.waitUntil(() => !app.shows('id:chat-stop') && app.shows('id:chat-message'), {
        timeout: 720000
      })
      await shot('live')
      if (agent !== 'Codex') {
        return
      }
      await wait('chat-fork')
      await input('Parent draft')
      await press('chat-fork')
      await app.waitUntil(
        () => app.shows('id:tab-0-2') && app.shows('id:chat-message') && !draft(),
        { timeout: 62000 }
      )
      await shot('forked')
      await press('chat-source')
      await app.waitUntil(() => draft() === 'Parent draft')
      await press('tab-0-2')
      await wait('active-tab-0-2')
      await wait('chat-side')
      const question =
        '/side Respond only with SUN_SIDE. Do not read files, use tools, or run commands.'
      await input(question)
      await app.waitUntil(() => draft() === question)
      await press('chat-send')
      await app.waitUntil(() => app.shows('id:tab-0-3'), { timeout: 94000 })
      await app.waitUntil(
        () =>
          !app.shows('id:chat-stop') &&
          app.texts().some((text) => /^SUN_SIDE[.!]?$/.test(text.trim())),
        { timeout: 460000 }
      )
      await shot('side')
      await press('chat-source')
      await app.waitUntil(() => draft() === 'Parent draft')
      await press('tab-0-2')
      await wait('chat-source')
      await app.waitUntil(() => !draft())
      await press('chat-source')
      await app.waitUntil(() => draft() === 'Parent draft')
      await press('chat-settings')
      await press('settings-chatContinue')
      await press('settings-close')
      await press('chat-terminal-fork')
      await wait('confirm')
      await shot('terminal-copy')
      await press('confirm')
      await app.waitUntil(() => app.shows('id:active-tab-0-4') && app.shows('id:terminal'), {
        timeout: 30000
      })
      await app.waitUntil(
        () =>
          app
            .texts()
            .some((text) => text.trim().length <= 18 && /SUN_READY[.!]?$/u.test(text.trim())),
        {
          timeout: 45000
        }
      )
      await shot('terminal-open')
      await press('tab-0-1')
      await app.waitUntil(() => draft() === 'Parent draft')
    } catch (error) {
      await shot('failed')
      throw error
    }
  }, 900000)
}
