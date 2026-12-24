import { requireTestHome } from '../tests/isolated'
import { open, test, expect } from 'nsh/test'

test('starts the desktop, receiving layout, catalog, settings and terminal frames on one connection', async () => {
  requireTestHome()
  const app = await open('./App.tsx', { width: 1440, height: 900, network: 'live' })
  await app.waitFor('id:workbench', { timeout: 20000 })
  expect(app.shows('id:status-bar')).toBe(true)
  await app.waitFor('id:terminal', { timeout: 15000 })
  expect(app.texts()).toContain('My Workspace')
  await app.waitUntil(() => app.texts().some((t) => t.includes('~/orca/projects/Home')), {
    timeout: 10000
  })
})
