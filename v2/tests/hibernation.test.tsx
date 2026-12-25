import { open, test } from 'nsh/test'
import { requireTestHome } from './isolated'

test('hibernate only a background pane and resume its recorded agent on selection', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 15000 })
  const press = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  await wait('terminal')
  await press('workspace-main')
  await wait('file-README.md')
  await press('tab-0-0')
  await wait('terminal')
  await press('file-README.md')
  await wait('rich-editor')
  await app.screenshot('hibernate-before.png')
  await app.waitFor('id:sleeping-agent', { timeout: 105000 })
  await app.screenshot('hibernate-sleep.png')
  await press('tab-0-0')
  await wait('terminal')
  await app.waitUntil(() => !app.shows('id:sleeping-agent'))
  await app.screenshot('hibernate-resume.png')
}, 158000)
