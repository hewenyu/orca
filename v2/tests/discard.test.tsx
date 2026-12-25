import { expect, test } from 'nsh/test'
import { sourceWindow } from './git'

test('a file edited after the discard prompt invalidates the whole selection', async () => {
  const { app, wait, press } = await sourceWindow()
  await wait('change-untracked-src/untracked.ts')
  await press('discard-all')
  await wait('confirm')
  await app.screenshot('discard-confirm.png')
  await app.wait(800)
  await press('confirm')
  await app.waitUntil(() => app.texts().some((t) => t.includes('changed. Review the')), {
    timeout: 7000
  })
  expect(app.shows('id:confirm')).toBe(true)
  await app.screenshot('discard-kept.png')
  await press('close-surface')
  await wait('change-unstaged-README.md')
  await wait('change-untracked-src/untracked.ts')
}, 30000)
