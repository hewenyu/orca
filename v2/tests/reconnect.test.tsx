import { requireTestHome } from './isolated'
import { expect, open, test } from 'nsh/test'
test('GTK restores the same workspace and its PTY through a daemon restart', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  async function connected(terminalCount: number) {
    await app.waitFor('id:terminal', { timeout: 25000 })
    await app.press('id:resources')
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('PID ')), { timeout: 5000 })
    const pid = app
      .texts()
      .find((t) => t.startsWith('PID '))
      ?.split(' ')[1]
    await app.press('id:close-surface')
    await app.waitUntil(() => app.texts().some((t) => t.includes('~/orca/projects/Home')), {
      timeout: 15000
    })
    expect(app.shows('id:workspace-My Workspace')).toBe(true)
    expect(app.count('id:terminal')).toBe(terminalCount)
    expect(app.shows(`id:runtime-${pid}`)).toBe(true)
    return pid
  }
  const before = await connected(1)
  await app.keyboard.press('Control+Shift+Right')
  await app.waitUntil(() => app.count('id:terminal') === 2, { timeout: 15000 })
  await app.waitFor('id:active-tab-1-0')
  await app.keyboard.press('Control+t')
  await app.waitFor('id:active-tab-1-1')
  await app.waitUntil(() => app.count('id:terminal') === 2, { timeout: 15000 })
  await app.press('id:tab-1-0')
  await app.waitFor('id:active-tab-1-0')
  await app.screenshot('sunshine-connected.png')
  await app.waitUntil(() => !app.shows(`id:runtime-${before}`), { timeout: 15000 })
  const after = await connected(2)
  await app.waitFor('id:active-tab-1-0')
  expect(app.shows('id:tab-1-1')).toBe(true)
  expect(app.count('id:dock-group')).toBe(2)
  expect(after).not.toBe(before)
  await app.screenshot('sunshine-reconnected.png')
})
