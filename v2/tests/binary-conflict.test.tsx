import { expect, test } from 'nsh/test'
import { sourceWindow } from './git'
test('keep deletion checks the binary file even when both previews are empty', async () => {
  const { app, wait, press, text } = await sourceWindow()
  const remove = async (path: string) => {
    await wait(`change-unstaged-${path}`)
    await press(`change-unstaged-${path}`)
    await wait('keep-deletion')
    await press('keep-deletion')
    await wait('confirm')
  }
  await remove('opaque.bin')
  await app.screenshot('binary-confirm.png')
  await app.wait(700)
  await press('confirm')
  await text('The file changed. Review the updated file before resolving.')
  expect(app.shows('id:confirm')).toBe(true)
  await app.screenshot('binary-kept.png')
  await press('close-surface')
  await remove('sun.png')
  await press('confirm')
  await wait('resolved-conflict')
  await wait('change-unstaged-opaque.bin')
}, 44000)
