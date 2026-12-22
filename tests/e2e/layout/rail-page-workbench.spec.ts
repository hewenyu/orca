import { expect, type Page } from '@stablyai/playwright-test'
import { waitForSessionReady } from '../desktop/renderer-probes/store'
import {
  bands,
  enter,
  rail,
  seedAutomations,
  seedSkills,
  test
} from './rail-page-workbench-fixture'

const layouts = [
  { width: 1280, theme: 'light' },
  { width: 560, theme: 'dark' },
  { width: 1280, theme: 'dark' },
  { width: 560, theme: 'light' }
] as const

// Why: keyboard drill-in; at 560px the pointer path to a submenu leaves the trigger and closes it.
async function pickPrFilterValue(page: Page, row: RegExp, value: string): Promise<void> {
  await page.getByRole('menuitem', { name: row }).focus()
  await page.keyboard.press('ArrowRight')
  const option = page.getByRole('menuitemradio', { name: value, exact: true })
  await option.focus()
  await page.keyboard.press('Enter')
  await expect(option).toHaveAttribute('aria-checked', 'true')
}

for (const layout of layouts) {
  const variant = `${layout.width}px ${layout.theme}`

  test(`Automations toolbar and Runs navigation at ${variant}`, async ({ orcaPage }) => {
    if (layout.width === 560) {
      await seedAutomations(orcaPage)
    }
    const { root, header, toolbar } = await enter(orcaPage, 'automations', 'Automations', layout)
    const search = toolbar.getByRole('textbox', { name: 'Search automations' })
    const searchButton = toolbar.getByRole('button', { name: 'Search', exact: true })
    await expect(layout.width === 560 ? searchButton : search).toBeVisible()
    await expect(toolbar).toHaveCSS('height', '42px')
    const newAutomation = header.getByRole('button', { name: 'New Automation' })
    await expect(newAutomation).toBeVisible()
    await expect(newAutomation).toHaveAttribute('data-contextual-tour-target', 'automations-create')
    await newAutomation.click()
    await expect(orcaPage.getByRole('dialog', { name: /create automation/i })).toBeVisible()
    await orcaPage.keyboard.press('ControlOrMeta+f')
    await expect(toolbar.locator('input')).not.toBeFocused()
    await orcaPage.keyboard.press('Escape')
    const filter = toolbar.getByRole('button', { name: 'Filters' })
    await filter.click()
    const status = orcaPage.getByRole('menuitem', { name: 'Status' })
    await expect(status).toBeVisible()
    await status.press('ArrowRight')
    await orcaPage.getByRole('menuitemradio', { name: 'Paused' }).click()
    await expect(filter).toHaveAccessibleName('Filters (1)')
    await expect(root.getByRole('button', { name: 'Remove Status filter' })).toBeVisible()
    await root.getByRole('button', { name: 'Remove Status filter' }).click()
    await orcaPage.keyboard.press('ControlOrMeta+f')
    await expect(search).toBeFocused()
    await search.fill('Example automation 18')
    if (layout.width === 560) {
      await expect(root.getByText('Example automation 18', { exact: true })).toBeVisible()
      await expect(root.getByText('Example automation 01', { exact: true })).toBeHidden()
    }
    await orcaPage.keyboard.press('Escape')
    await expect(search).toHaveValue('')
    if (layout.width === 560) {
      await orcaPage.keyboard.press('Escape')
      await expect(search).toBeHidden()
    }
    const runs = toolbar.getByRole('button', { name: 'Runs' })
    await expect(runs).toHaveAttribute('data-contextual-tour-target', 'automations-runs')
    await runs.click()
    await expect(runs).toHaveAttribute('aria-current', 'page')
    await expect(
      layout.width === 560 ? searchButton : toolbar.getByRole('textbox', { name: 'Search runs' })
    ).toBeVisible()
    await expect(header.getByRole('button', { name: 'Refresh runs' })).toBeVisible()
    await toolbar.getByRole('button', { name: 'Automations' }).click()
    await expect(layout.width === 560 ? searchButton : search).toBeVisible()
  })

  test(`Local skill selection and search at ${variant}`, async ({ electronApp, orcaPage }) => {
    await seedSkills(electronApp)
    await waitForSessionReady(orcaPage)
    const seededCount = await orcaPage.evaluate(async () => {
      const discovery = await window.api.skills.discover({ refresh: true })
      return discovery.skills.filter((skill) => skill.name.startsWith('workbench-example-')).length
    })
    expect(seededCount).toBe(20)
    const { header, toolbar, root } = await enter(orcaPage, 'skills', 'Skills', layout)
    await expect(toolbar).toHaveCSS('height', '42px')
    await expect(header.getByText('This machine', { exact: true })).toBeHidden()
    await expect(root.getByText('workbench-example-01', { exact: true })).toBeVisible()
    const firstSkill = root.getByRole('option', { name: /workbench-example-01/ })
    const rowActions = firstSkill.getByRole('button', { name: 'Actions for workbench-example-01' })
    await expect(rowActions).toBeHidden()
    await firstSkill.focus()
    await orcaPage.keyboard.press('Tab')
    await expect(rowActions).toBeFocused()
    const search = toolbar.getByRole('textbox', { name: 'Search skills' })
    const searchButton = toolbar.getByRole('button', { name: 'Search', exact: true })
    const closeSearch = toolbar.getByRole('button', { name: 'Close search' })
    if (layout.width === 560) {
      await searchButton.click()
      await expect(closeSearch).toBeVisible()
    }
    await search.fill('workbench-example-20')
    await expect(root.getByText('workbench-example-20', { exact: true })).toBeVisible()
    await expect(root.getByText('workbench-example-01', { exact: true })).toBeHidden()
    if (layout.width === 560) {
      await closeSearch.click()
      await expect(searchButton).toBeFocused()
      await expect(search).toBeHidden()
      await searchButton.click()
      await expect(search).toHaveValue('workbench-example-20')
      await closeSearch.press('Enter')
      await expect(searchButton).toBeFocused()
    }
    await expect(header.getByRole('button', { name: 'Share skills' })).toHaveCount(0)
    await expect(header.getByRole('button', { name: 'Install from link' })).toHaveCount(0)
  })

  test(`Tasks retains GitHub navigation and search at ${variant}`, async ({ orcaPage }) => {
    await waitForSessionReady(orcaPage)
    await orcaPage.evaluate(() =>
      window.__store!.getState().updateSettings({ defaultTaskSource: 'github' })
    )
    const { header, toolbar, root } = await enter(orcaPage, 'tasks', 'Tasks', layout)
    await expect(
      header.locator('[data-contextual-tour-target="tasks-source-filters"]')
    ).toBeVisible()
    await expect(header.locator('[data-contextual-tour-target="tasks-actions"]')).toBeVisible()
    await expect(
      toolbar.locator('[data-contextual-tour-target="tasks-search-presets"]')
    ).toBeVisible()
    await expect(header.getByRole('button', { name: 'Close tasks' })).toBeHidden()
    const search = toolbar.getByRole('textbox')
    await orcaPage.keyboard.press('ControlOrMeta+f')
    await expect(search).toBeFocused()
    if (layout.width === 560) {
      await orcaPage.keyboard.press('Escape')
      await expect(search).toBeHidden()
    }
    await toolbar.getByRole('button', { name: 'Filters' }).click()
    await pickPrFilterValue(orcaPage, /^Status/, 'Closed')
    await orcaPage.keyboard.press('Escape')
    await expect(orcaPage.getByRole('menu')).toHaveCount(0)
    if (layout.width === 560) {
      await toolbar.getByRole('button', { name: 'Search', exact: true }).click()
    }
    await expect(search).toHaveValue(/is:closed/)
    await root.getByRole('button', { name: 'Remove Status filter' }).click()
    if (layout.width === 560) {
      await toolbar.getByRole('button', { name: 'Search', exact: true }).click()
    }
    await expect(search).toHaveValue(/is:open/)
    await rail(orcaPage, 'workspaces').click()
    await expect(root).toBeHidden()
  })
}

test('Sidebar destinations keep their Close button and page search with the rail off', async ({
  orcaPage
}) => {
  await orcaPage.setViewportSize({ width: 1280, height: 800 })
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(async () => {
    const state = window.__store!.getState()
    await state.updateSettings({
      experimentalAppRail: false,
      showTasksButton: true,
      showSkillsButton: true,
      defaultTaskSource: 'github'
    })
    state.setSidebarOpen(true)
  })
  const { header, toolbar } = bands(orcaPage)
  await orcaPage.locator('[data-contextual-tour-target="sidebar-tasks"]').click()
  await expect(toolbar.getByRole('textbox')).toBeVisible()
  const worktreeSidebar = orcaPage.getByRole('listbox', { name: 'Worktrees' })
  await worktreeSidebar.focus()
  await expect(worktreeSidebar).toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.getByRole('textbox')).toBeFocused()
  await worktreeSidebar.focus()
  await orcaPage.evaluate(() =>
    window.__store!.getState().setKeybindingOverride('page.search', ['Mod+Alt+Shift+J'])
  )
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.getByRole('textbox')).not.toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+Alt+Shift+J')
  await expect(toolbar.getByRole('textbox')).toBeFocused()
  await header.getByRole('button', { name: 'Close tasks' }).click()
  await expect(header.getByRole('heading', { name: 'Tasks' })).toBeHidden()
  await orcaPage.getByRole('button', { name: 'Skills', exact: true }).click()
  const skillsSearch = toolbar.getByRole('textbox', { name: 'Search skills' })
  const closeSkills = header.getByRole('button', { name: 'Close skills' })
  await expect(skillsSearch).toBeVisible()
  await closeSkills.focus()
  await orcaPage.keyboard.press('ControlOrMeta+Alt+Shift+J')
  await expect(skillsSearch).toBeFocused()
  await closeSkills.click()
  await expect(header.getByRole('heading', { name: 'Skills' })).toBeHidden()
})

test('Tasks retains keyboard view selection, draft filtering and rail history', async ({
  orcaPage
}, info) => {
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() =>
    window.__store!.getState().updateSettings({
      defaultTaskSource: 'github',
      defaultTaskViewPreset: 'issues'
    })
  )
  const { header, toolbar, root } = await enter(orcaPage, 'tasks', 'Tasks', {
    width: 560,
    theme: 'dark'
  })
  const filters = toolbar.getByRole('button', { name: /^Filters/ })
  const searchButton = toolbar.getByRole('button', { name: 'Search', exact: true })
  await filters.click()
  const state = orcaPage.getByRole('group', { name: 'State', exact: true })
  const preset = orcaPage.getByRole('group', { name: 'Preset', exact: true })
  await expect(state.getByRole('button', { name: 'Open', exact: true })).toBeVisible()
  await expect(preset.getByRole('button', { name: 'Open', exact: true })).toBeVisible()
  const assigned = preset.getByRole('button', { name: 'Assigned to me', exact: true })
  await expect(assigned).toBeVisible()
  await orcaPage.screenshot({ path: info.outputPath('tasks-issue-presets.png') })
  await assigned.click()
  await orcaPage.keyboard.press('Escape')
  await searchButton.click()
  await expect(toolbar.getByRole('textbox')).toHaveValue(/assignee:@me/)
  await orcaPage.keyboard.press('Escape')

  const issues = toolbar.getByRole('radio', { name: 'Issues', exact: true })
  await issues.focus()
  await orcaPage.keyboard.press('ArrowLeft')
  const prs = toolbar.getByRole('radio', { name: 'PRs', exact: true })
  await expect(prs).toBeFocused()
  await expect(issues).toHaveAttribute('aria-checked', 'true')
  await orcaPage.keyboard.press('Enter')
  await expect(prs).toHaveAttribute('aria-checked', 'true')

  await filters.click()
  await expect(orcaPage.getByRole('menuitem', { name: /^Status\s*Open$/ })).toBeVisible()
  const show = orcaPage.getByRole('menuitem', { name: /^Show\s*Everyone$/ })
  await expect(show).toBeVisible()
  await orcaPage.screenshot({ path: info.outputPath('tasks-pr-filters.png') })
  await pickPrFilterValue(orcaPage, /^Show/, 'Mine')
  await orcaPage.keyboard.press('ArrowLeft')
  const draftOnly = orcaPage.getByRole('menuitemcheckbox', { name: 'Draft only' })
  await draftOnly.focus()
  await orcaPage.keyboard.press('Enter')
  await expect(draftOnly).toHaveAttribute('aria-checked', 'true')
  await orcaPage.keyboard.press('Escape')
  await expect(orcaPage.getByRole('menu')).toHaveCount(0)
  await searchButton.click()
  await expect(toolbar.getByRole('textbox')).toHaveValue(/author:@me/)
  await expect(toolbar.getByRole('textbox')).toHaveValue(/(?:is:)?draft/)

  await rail(orcaPage, 'automations').click()
  await expect(header.getByRole('heading', { name: 'Automations', exact: true })).toBeVisible()
  await orcaPage.getByRole('button', { name: 'Go back', exact: true }).click()
  await expect(root.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()
  await orcaPage.getByRole('button', { name: 'Go forward', exact: true }).click()
  await expect(header.getByRole('heading', { name: 'Automations', exact: true })).toBeVisible()
})

test('The rail still respects an unsaved Settings draft', async ({ orcaPage }) => {
  await orcaPage.setViewportSize({ width: 1280, height: 800 })
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(async () => {
    const state = window.__store!.getState()
    await state.updateSettings({ experimentalAppRail: true, showTasksButton: true })
    state.openSettingsTarget({ pane: 'git', repoId: null })
    state.openSettingsPage()
  })
  const commandTemplate = orcaPage.getByRole('textbox', { name: 'Command template' }).first()
  await expect(commandTemplate).toBeVisible()
  const original = await commandTemplate.inputValue()
  await commandTemplate.fill('Print the example label')
  await rail(orcaPage, 'tasks').click()
  const confirmation = orcaPage.getByRole('dialog', { name: 'Discard unsaved AI settings?' })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(commandTemplate).toHaveValue('Print the example label')
  await commandTemplate.fill(original)
  await rail(orcaPage, 'tasks').click()
  await expect(bands(orcaPage).header.getByRole('heading', { name: 'Tasks' })).toBeVisible()
})

test('The floating terminal and editor keep Find when Tasks is open', async ({ orcaPage }) => {
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(() =>
    window.__store!.getState().updateSettings({
      floatingTerminalEnabled: true,
      floatingTerminalTriggerLocation: 'floating-button',
      defaultTaskSource: 'github'
    })
  )
  const { toolbar } = await enter(orcaPage, 'tasks', 'Tasks', { width: 1280, theme: 'dark' })
  const launcher = orcaPage.getByRole('button', { name: 'Show floating workspace', exact: true })
  await launcher.focus()
  await expect(launcher).toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.getByRole('textbox')).toBeFocused()
  await launcher.click()
  const panel = orcaPage.locator('[data-floating-terminal-panel]')
  const newTerminal = panel.getByRole('button', { name: /^New Terminal/ })
  await newTerminal.click()
  const terminal = panel.locator('.xterm').first()
  await terminal.click()
  await expect(panel.locator('.xterm-helper-textarea').first()).toBeFocused()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.getByRole('textbox')).not.toBeFocused()

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setFloatingWorkspacePanelOpen(false)
    state.openSettingsTarget({ pane: 'shortcuts', repoId: null })
    state.openSettingsPage()
  })
  await orcaPage.getByRole('button', { name: 'Edit file in Orca', exact: true }).click()
  const editor = panel.locator('.monaco-editor').first()
  await expect(editor).toBeVisible()
  await rail(orcaPage, 'tasks').click()
  await expect(toolbar).toBeVisible()
  await editor.locator('.view-lines').click()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(editor.locator('.find-widget')).toBeVisible()
  await expect(toolbar.getByRole('textbox')).not.toBeFocused()
})

test('Find leaves hidden Tasks list controls alone on issue detail', async ({ orcaPage }) => {
  await waitForSessionReady(orcaPage)
  await orcaPage.evaluate(async () => {
    const store = window.__store!
    const state = store.getState()
    const repo = state.repos[0]
    if (!repo) {
      throw new Error('Expected the disposable fixture project')
    }
    const row = {
      id: 'workbench-detail-issue',
      type: 'issue' as const,
      number: 42,
      title: 'Example detail task',
      state: 'open' as const,
      url: 'https://github.example.invalid/example/workbench/issues/42',
      labels: [],
      updatedAt: '2026-01-02T00:00:00Z',
      author: null,
      repoId: repo.id,
      repoHostId: 'local' as const
    }
    await state.updateSettings({ defaultTaskSource: 'github', defaultTaskViewPreset: 'issues' })
    store.setState((current) => ({
      repos: current.repos.map((candidate) =>
        candidate.id === repo.id
          ? {
              ...candidate,
              displayName: 'Example Workbench',
              upstream: { owner: 'example', repo: 'workbench' }
            }
          : candidate
      ),
      getCachedWorkItems: () => [row],
      fetchWorkItems: async () => [row]
    }))
  })
  const { toolbar, root } = await enter(orcaPage, 'tasks', 'Tasks', { width: 1280, theme: 'light' })
  await root.getByText('Example detail task', { exact: true }).click()
  await expect(toolbar).toBeHidden()
  await orcaPage.keyboard.press('ControlOrMeta+f')
  await expect(toolbar.locator('input')).not.toBeFocused()
  await expect(toolbar).toBeHidden()
})
