import { open } from 'nsh/test'
import { requireTestHome } from './isolated'
export async function openProject(hub = true) {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 15000 })
  const press = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const submit = async () => {
    await press('confirm')
    await app.waitUntil(() => !app.shows('id:confirm'), { timeout: 15000 })
  }
  const shot = (s: string) => app.screenshot(`prefs-${s}.png`)
  const has = (s: string) => app.waitUntil(() => app.texts().includes(s), { timeout: 8500 })
  const key = (s: string) => app.keyboard.press(s)
  await wait('terminal')
  await press('project-Sunshine >> id:workspace-main')
  await wait('file-README.md')
  if (hub) {
    await press('settings')
    await press('settings-project-Sunshine')
    await wait('project-general')
  }
  const page = async (id: string, control: string) => {
    await press(`project-${id}`)
    await wait(control)
  }
  const back = async () => {
    await press('project-back')
    await wait('project-general')
  }
  const enter = async (id: string, v: string) => {
    await wait(id)
    await app.clear(`id:${id}`)
    await app.type(`id:${id}`, v)
  }
  const closed = async (id: string) =>
    app.waitUntil(() => !app.shows(`id:${id}`), { timeout: 6500 })
  const save = async (id: string, v: string) => {
    await enter(id, v)
    await press(`${id}-save`)
    await closed(`${id}-save`)
  }

  return { app, wait, press, submit, shot, has, key, page, back, enter, closed, save }
}
