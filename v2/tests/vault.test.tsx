import { expect, open, test } from 'nsh/test'
import { requireTestHome } from './isolated'

test('browse local history, search the opted-in index and remove only the confirmed session', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { width: 1440, height: 900, network: 'live' })
  const has = (text: string) => app.texts().some((t) => t.includes(text))
  async function waitFor(hint: string, predicate: () => boolean) {
    try {
      await app.waitUntil(predicate, { timeout: 14000 })
    } catch (error) {
      await app.screenshot('vault-failure.png')
      console.log('Waiting for', hint, JSON.stringify(app.texts().slice(-24)))
      throw error
    }
  }
  const press = async (id: string) => {
    await waitFor(id, () => app.shows(`id:${id}`))
    await app.press(`id:${id}`)
  }
  const shot = (name: string) => app.screenshot(`vault-${name}.png`)
  await press('workspace-main')
  await press('panel-agents')
  await waitFor('title', () => has('SUN_HISTORY'))
  expect(has('OTHER_WINDOW')).toBe(false)
  await shot('workspace')
  await press('vault-all')
  await waitFor('other', () => has('OTHER_WINDOW'))
  expect(has('SUN_HISTORY')).toBe(true)
  await shot('all')
  await press('vault-project')
  await waitFor('project', () => has('SUN_HISTORY') && !has('OTHER_WINDOW'))
  await press('vault-session-0')
  await press('vault-actions-0')
  await app.chooseMenuItem('Copy opening message')
  await waitFor('original prompt', () => app.clipboard()?.includes('SUN_HISTORY') === true)
  await shot('preview')
  await press('vault-actions-0')
  await app.chooseMenuItem('Copy resume command')
  await waitFor('CLI command', () => app.clipboard()?.includes('claude --resume') === true)
  await press('vault-resume-0')
  await press('close-surface')
  await press('vault-actions-0')
  await app.chooseMenuItem('Delete session…')
  await press('close-surface')
  await press('vault-refresh')
  await waitFor('untouched', () => has('SUN_HISTORY'))
  await app.type('id:vault-query', 'SUN_HISTORY')
  await waitFor(
    'preview result',
    () => app.texts().includes('1 preview result') && has('SUN_HISTORY')
  )
  await press('vault-enable')
  await shot('opt-in')
  await press('confirm')
  await waitFor('indexed row', () => app.texts().includes('1 indexed result') && has('SUN_HISTORY'))
  expect(has('OTHER_WINDOW')).toBe(false)
  await shot('results')
  await press('vault-filter')
  await app.chooseMenuItem('Codex')
  await waitFor('filtered', () => has('No matching sessions') && !app.shows('id:vault-session-0'))
  await press('clear-agent')
  await waitFor('clear agent', () => app.texts().includes('1 indexed result'))
  await press('vault-clear')
  await press('vault-filter')
  await app.chooseMenuItem('Disable full-text search…')
  await press('confirm')
  await waitFor('index off', () => has('Local history') && has('SUN_HISTORY'))
  await press('vault-filter')
  await app.chooseMenuItem('Clear search index…')
  await press('confirm')
  await waitFor('after clear', () => has('SUN_HISTORY') && !app.shows('id:confirm'))
  await press('vault-session-0')
  await press('vault-actions-0')
  await app.chooseMenuItem('Delete session…')
  await shot('delete')
  await press('confirm')
  await waitFor('deleted', () => has('No agent sessions found') && !has('SUN_HISTORY'))
  await press('vault-all')
  await waitFor('other unaffected', () => has('OTHER_WINDOW') && !has('SUN_HISTORY'))
  await shot('remaining')
  await press('vault-session-0')
  await press('vault-resume-0')
  await press('confirm')
  await waitFor('shell startup', () => !app.shows('id:confirm') && app.shows('id:tab-0-1'))
  await waitFor('CLI resume', () =>
    app
      .texts()
      .some((t) =>
        /Claude Code|Welcome to Claude|Choose the text style|Trust this folder|Looks good|Select login method/i.test(
          t
        )
      )
  )
  expect(has('command not found')).toBe(false)
  await shot('terminal')
}, 75000)
