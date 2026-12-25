import { test, expect } from 'nsh/test'
import { openProject } from './hub'
test('repository recipes and review preferences are scoped to one project', async () => {
  const { app, press, shot, has, page, save } = await openProject()
  await page('source', 'project-gh')
  await press('project-ai-no')
  await has('Saved')
  await save('git-template-commitMessage', '{basePrompt} Focus on Linux.')
  await press('git-agent-commitMessage')
  await app.chooseMenuItem('Codex')
  await app.wait(350)
  await save('git-arguments-commitMessage', '--quiet')
  await shot('project-ai')
  await save('git-template-branchName', '{basePrompt} Pick a readable branch.')
  await press('reset-branchName')
  await app.waitUntil(
    () => app.value('id:git-template-branchName')?.includes('readable') === false,
    {
      timeout: 6000
    }
  )
  await press('project-pr-draft-yes')
  await app.wait(400)
  await press('settings-project-Library')
  await page('source', 'project-gh')
  expect(app.value('id:git-template-commitMessage')?.includes('Linux.')).toBe(false)
  await press('settings-project-Sunshine')
  await page('source', 'project-gh')
  expect(app.value('id:git-template-commitMessage')).toBe('{basePrompt} Focus on Linux.')
  await press('project-ai-global')
  await app.wait(450)
}, 90000)
