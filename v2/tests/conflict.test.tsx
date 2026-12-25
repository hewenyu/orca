import { hasGitConflictMarkers } from '../../src/shared/git/diff/conflict-markers'
import { expect, test } from 'nsh/test'
import { sourceWindow } from './git'
import { parseConflicts, resolveText } from '../desktop/git/conflicts'

test('conflict choices retain line endings, unchanged text, and missing final newline', () => {
  const a =
    'start\r\n<<<<<<< HEAD\r\none\r\n||||||| base\r\nbase\r\n=======\r\ntwo\r\n>>>>>>> other\r\n'
  const b = 'between\n<<<<<<<< HEAD\n========\nthree\n>>>>>>>> next\nend'
  const { blocks } = parseConflicts(a + b)
  expect(blocks.length).toBe(2)
  expect(blocks[0].base).toBe('base\r\n')
  expect(resolveText(a + b, { [blocks[0].at]: 'both', [blocks[1].at]: 'current' })).toBe(
    'start\r\none\r\ntwo\r\nbetween\nend'
  )
  expect(hasGitConflictMarkers('new\n=======\r\nold')).toBe(true)
  expect(hasGitConflictMarkers('<<<<<<<HEAD\nnew')).toBe(true)
  expect(hasGitConflictMarkers('new\n>>>>>>>> next')).toBe(true)
  expect(hasGitConflictMarkers(resolveText(a, { [blocks[0].at]: 'both' }))).toBe(false)
  expect(() => resolveText(a, {})).toThrow('Choose a resolution')
  expect(() => resolveText('<<<<<<< HEAD\nincomplete\n', {})).toThrow('incomplete conflict markers')
})

test('resolve a paused merge and stage only the chosen change', async () => {
  const { app, wait, press, text } = await sourceWindow()
  await press('panel-checks')
  await text('Merge in progress')
  await app.screenshot('checks-conflict.png')
  await press('panel-source')
  await wait('change-unstaged-README.md')
  await press('change-unstaged-README.md')
  await wait('incoming-0')
  await text('Common ancestor')
  await text('# Sunshine desktop')
  await app.screenshot('source-merge.png')
  await press('incoming-0')
  await text('1 / 1')
  expect(app.texts()).toContain('# Workspace')
  await press('resolve-file')
  await wait('resolved-conflict')
  await wait('git-continue')
  await app.screenshot('source-resolved.png')
  await press('git-continue')
  await text('No changes')
}, 40000)
