import { open } from 'nsh/test'
import { requireTestHome } from './isolated'

export async function sourceWindow() {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { width: 1440, height: 900, network: 'live' })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 12000 })
  const press = (id: string) => app.press(`id:${id}`)
  const text = (message: string) =>
    app.waitUntil(() => app.texts().includes(message), { timeout: 12000 })
  const menu = async (name: string) => {
    await press('git-menu')
    await app.chooseMenuItem(name)
  }
  await wait('terminal')
  await press('workspace-main')
  await wait('panel-source')
  await press('panel-source')
  await wait('source-control')
  return { app, wait, press, text, menu }
}
