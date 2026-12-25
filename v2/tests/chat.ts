import { open } from 'nsh/test'
import { requireTestHome } from './isolated'

export async function startChat(agent: 'Claude' | 'Codex' | 'Antigravity') {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { width: 1440, height: 900, network: 'live' })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 18000 })
  const press = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const shot = (name: string) => app.screenshot(`chat-${agent.toLowerCase()}-${name}.png`)
  const input = (text: string) => app.type('id:chat-input', text)
  await wait('terminal')
  await press('workspace-main')
  await wait('file-README.md')
  await press('new-tab')
  await press('add-chat')
  await app.chooseMenuItem(`${agent} Chat`)
  await wait('chat-input')
  return { app, wait, press, shot, input }
}
