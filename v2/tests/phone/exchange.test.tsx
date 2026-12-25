import { expect, test } from 'nsh/test'
import { receive } from './receive'

test('exchange line comments across the paired application windows', async () => {
  const { desktop, app, tap, wait, press, read, shot } = await receive('From the phone')
  await desktop.screenshot('received-note.png')
  await press('send-saved-comment')
  expect(desktop.menu()?.map((item) => item.label)).toContain('New Codex chat')
  await desktop.keyboard.press('Escape')
  await press('remove-saved-comment')
  await press('confirm')
  await desktop.waitUntil(
    () => !desktop.shows('id:saved-comment') && !desktop.shows('id:confirm'),
    { timeout: 13000 }
  )
  await press('new-comment')
  await desktop.waitFor('id:comment')
  await desktop.type('id:comment', 'From the desktop')
  await press('done-comment')
  await desktop.screenshot('share-note.png')
  await press('save-shared-comment')
  await desktop.waitFor('id:saved-comment', { timeout: 13000 })
  await read('From the desktop')
  await desktop.screenshot('shared-note.png')
  await tap('changes')
  await tap('change-src/main.ts')
  await wait('diff')
  await tap('notes')
  await wait('note-body')
  expect(app.texts()).toContain('From the desktop')
  expect(app.count('id:note-body')).toBe(1)
  await shot('shared-note')
}, 117000)
