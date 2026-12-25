import { open, test } from 'nsh/test'
import { requireTestHome } from './isolated'

test('running workers keep the previous team revision until the run ends', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 15000 })
  async function press(id: string) {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const has = (text: string) => app.waitUntil(() => app.texts().includes(text), { timeout: 12000 })
  await wait('terminal')
  await press('workspace-main')
  await wait('file-README.md')
  await press('settings')
  await press('settings-page-orchestration')
  await wait('global-add-worker')
  await press('init-team')
  await wait('project-override')
  await press('work-mode-dev')
  await app.scroll('id:settings-content-orchestration', 920)
  await press('dev-run')
  await has('Current Run')
  await app.screenshot('team-live.png')
  await wait('team-pending')
  await has('Linux review')
  await app.screenshot('team-pending.png')
  await has('Start Dev Run')
  await app.waitUntil(() => !app.shows('id:team-pending'), { timeout: 6000 })
  await press('reset-team')
  await press('confirm')
  await wait('project-inherited')
}, 75000)
