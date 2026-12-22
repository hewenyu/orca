import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { physicalReload } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { chatTabCommandsSettled } from '../../runtime/terminal/layout/session-layout-apply.test-fixture'
import { O, OTHER, rig, sessions, settleTeammateRig, type Tabs } from './teammate-tabs.test-support'
import { TEAMMATE_HOMES_SESSION_PARTITION } from '../../../shared/workspace-session/teammate-homes-session-partition'
import { openTerminal, startTerminalsOnTheHost } from './teammate-terminals.test-support'
import { ownersSide, type Rig } from './teammate-browser-pages.test-support'
import { installHookStatusSessionTabsRepublish } from '../../agent-hooks/runtime/hook-status-session-tabs-republish'
import type { AgentHookStatusRowMutation } from '../../agent-hooks/server/server-types'
import { chatPaneKey } from '../../../shared/agent-session/view/structured-agent-session-projection'

afterEach(async () => {
  await settleTeammateRig()
})

const openFile = async (r: Rig, deviceId: string, relativePath: string) =>
  z.object({ activeTabId: z.string().nullable() }).parse(
    await r.call(deviceId, 'session.tabs.openFile', {
      worktree: `id:${r.workspace}`,
      relativePath
    })
  ).activeTabId
const tabIds = (tabs: Tabs) => tabs.tabs.map((tab) => tab.id)

it('keeps the removed browser out of local and legacy shared tab lists', async () => {
  const r = await rig()
  for (const [client, code] of [
    ['owner-desk', 'method_not_found'],
    ['mate-desk', 'forbidden']
  ] as const) {
    const before = tabIds(await r.list(client))
    const reply = await r.send(client, 'browser.tabCreate', {
      worktree: `id:${r.workspace}`,
      url: 'about:blank'
    })
    expect(reply).toMatchObject({ ok: false, error: { code } })
    expect(tabIds(await r.list(client))).toEqual(before)
  }
})

it('opens a teammate’s terminal and file in their own list alone, each shown where they opened it', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  await r.reveal('owner-desk', O)
  // The owner's own terminal there, as before.
  const ownersTerminal = await openTerminal(r, 'owner-desk')
  expect(tabIds(await r.list('owner-phone'))).toContain(ownersTerminal.id)
  await chatTabCommandsSettled()
  const before = await ownersSide(r)

  const terminal = await openTerminal(r, 'mate-desk')
  const shown = await r.list('mate-desk')
  expect(shown.activeTabId).toBe(terminal.id)
  // Its group lists and picks the terminal by its parent tab, as every list's groups do.
  const { parentTabId } = z
    .object({ parentTabId: z.string() })
    .parse(shown.tabs.find((tab) => tab.id === terminal.id))
  expect(shown.tabGroups).toMatchObject([{ activeTabId: parentTabId }])
  // Unprojected too: a device with no pick of its own reads the list's own group.
  expect((await r.list('mate-phone')).tabGroups).toMatchObject([{ activeTabId: parentTabId }])
  const file = await openFile(r, 'mate-desk', 'notes/plan.md')
  await chatTabCommandsSettled()

  const mates = await r.list('mate-phone')
  expect(tabIds(mates)).toEqual([terminal.id, file])
  // Each device keeps its own pick: the one that opened them shows them, as on a paired server.
  expect(mates.tabGroups).toMatchObject([{ tabOrder: [parentTabId, file] }])
  expect(mates.tabs.at(-1)).toMatchObject({ type: 'markdown', relativePath: 'notes/plan.md' })
  expect((await r.list('mate-desk')).activeTabId).toBe(file)
  expect(await ownersSide(r)).toBe(before)
  const otherTabs = await r.list('other-desk')
  expect(r.homeOf(OTHER)).toBeNull()
  expect(sessions(otherTabs)).toEqual([])
  expect(tabIds(otherTabs)).not.toContain(terminal.id)
  expect(tabIds(otherTabs)).not.toContain(file)
  // The owner's census never names the teammate's terminal, so no window of the owner's adopts it.
  const census = z
    .object({ terminals: z.array(z.looseObject({ ptyId: z.string().nullable() })) })
    .parse(await r.call('owner-desk', 'terminal.list', { worktree: `id:${r.workspace}` }))
  expect(census.terminals.map((row) => row.ptyId)).not.toContain(terminal.ptyId)

  // Closing ends each in their list alone; the host's list never hears of the exit.
  await r.call('mate-desk', 'session.tabs.close', {
    worktree: `id:${r.workspace}`,
    tabId: terminal.id,
    reason: 'user'
  })
  await chatTabCommandsSettled()
  expect(tabIds(await r.list('mate-phone'))).toEqual([file])
  expect(r.runtime['ptysById'].get(terminal.ptyId)?.connected).not.toBe(true)
  expect(await ownersSide(r)).toBe(before)
  await r.call('mate-desk', 'session.tabs.close', {
    worktree: `id:${r.workspace}`,
    tabId: file,
    reason: 'user'
  })
  expect(tabIds(await r.list('mate-desk'))).toEqual([])
  expect(await ownersSide(r)).toBe(before)
})

/** The hook server's status rows, as the runtime's republisher hears them. */
function hookStatusRows(r: Rig): {
  report: (identity: AgentHookStatusRowMutation['after']) => void
  uninstall: () => void
} {
  let mutate: ((mutation: AgentHookStatusRowMutation) => void) | undefined
  const uninstall = installHookStatusSessionTabsRepublish(
    {
      subscribeStatusRowMutations: (listener) => {
        mutate = listener
        return () => {}
      },
      subscribeStatusFreshness: () => () => {}
    },
    () => r.runtime
  )
  return { report: (after) => mutate?.({ before: null, after }), uninstall }
}

it('keeps a hook status from a teammate’s terminal or chat out of the owner’s list', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  await openTerminal(r, 'owner-desk')
  const matesTerminal = await openTerminal(r, 'mate-desk')
  const matesChat = await r.create('mate-desk')
  await chatTabCommandsSettled()
  const hooks = hookStatusRows(r)
  const ownersFrames = await r.subscribe('owner-phone')
  // The owner's first read settles their own pick into their list's group.
  await ownersSide(r)
  const before = await ownersSide(r)
  const framesBefore = ownersFrames.length
  const matesFrames = await r.subscribe('mate-phone')

  // An agent in Mate's terminal reports as a hook script does: its pane and workspace, no handle.
  const [tabId, leafId] = matesTerminal.id.split('::')
  let matesBefore = matesFrames.length
  hooks.report({ paneKey: makePaneKey(tabId!, leafId!), worktreeId: r.workspace })
  await vi.waitFor(() => expect(matesFrames.length).toBeGreaterThan(matesBefore))
  // Mate's chat runs a turn.
  matesBefore = matesFrames.length
  hooks.report({
    paneKey: chatPaneKey(matesChat),
    worktreeId: r.workspace
  })
  await vi.waitFor(() => expect(matesFrames.length).toBeGreaterThan(matesBefore))
  // A row no chat, terminal or pane here names (its terminal long gone) reaches no list.
  hooks.report({ paneKey: makePaneKey(randomUUID(), randomUUID()), worktreeId: r.workspace })
  await chatTabCommandsSettled()
  hooks.uninstall()
  expect(ownersFrames.length).toBe(framesBefore)
  expect(await ownersSide(r)).toBe(before)
})

it('still republishes a hook status from the owner’s restored terminal and legacy pane', async () => {
  const first = await rig()
  startTerminalsOnTheHost(first)
  const ownersTerminal = await openTerminal(first, 'owner-desk')
  await chatTabCommandsSettled()
  // Restored after a restart: the host's list keeps its tab, with no process or window pane yet.
  const r = await rig({ opened: await physicalReload(first) })
  await r.list('owner-desk')
  const snapshot = r.runtime['mobileSessionTabsByWorktree'].get(r.workspace)!
  const restored = snapshot.tabs.find((tab) => tab.id === ownersTerminal.id)
  expect(r.runtime['ptysById'].get(ownersTerminal.ptyId)).toBeUndefined()
  if (restored?.type !== 'terminal') {
    throw new Error('the owner’s restored terminal is not in the host’s list')
  }
  // A tab an older window saved with a numeric pane id.
  r.runtime['storeMobileSessionSnapshot'](r.workspace, {
    ...snapshot,
    tabs: [
      ...snapshot.tabs,
      { ...restored, id: 'legacy-tab::pane:1', parentTabId: 'legacy-tab', leafId: 'pane:1' }
    ]
  })
  const hooks = hookStatusRows(r)
  const ownersFrames = await r.subscribe('owner-phone')
  const [tabId, leafId] = ownersTerminal.id.split('::')
  for (const paneKey of [makePaneKey(tabId!, leafId!), 'legacy-tab:1']) {
    const before = ownersFrames.length
    hooks.report({ paneKey, worktreeId: r.workspace })
    await vi.waitFor(() => expect(ownersFrames.length, paneKey).toBeGreaterThan(before))
  }
  hooks.uninstall()
})

it('shows the name a teammate gives their terminal in their own list', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  const matesTerminal = await openTerminal(r, 'mate-desk')
  await chatTabCommandsSettled()
  await r.call('mate-desk', 'terminal.rename', { terminal: matesTerminal.terminal, title: 'Build' })
  await chatTabCommandsSettled()
  expect(
    (await r.list('mate-phone')).tabs.find((tab) => tab.id === matesTerminal.id)
  ).toMatchObject({ customTitle: 'Build' })
})

it('redraws a teammate’s list alone when their terminal’s title changes', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  await openTerminal(r, 'owner-desk')
  const matesTerminal = await openTerminal(r, 'mate-desk')
  await chatTabCommandsSettled()
  const ownersFrames = await r.subscribe('owner-phone')
  const before = await ownersSide(r)
  const framesBefore = ownersFrames.length
  const matesFrames = await r.subscribe('mate-phone')

  r.runtime.onPtyData(matesTerminal.ptyId, '\x1b]0;Mate build\x07', 1)
  await vi.waitFor(() =>
    expect(matesFrames.at(-1)?.tabs.find((tab) => tab.id === matesTerminal.id)).toMatchObject({
      title: 'Mate build'
    })
  )
  await chatTabCommandsSettled()
  expect(ownersFrames.length).toBe(framesBefore)
  expect(await ownersSide(r)).toBe(before)
})

it('never adopts a teammate’s terminal into the host’s saved layout', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  // The host's live terminals, as its controller lists them.
  r.runtime['ptyController'] = { ...r.runtime['ptyController']!, listProcesses: async () => [] }
  const matesTerminal = await openTerminal(r, 'mate-desk')
  await chatTabCommandsSettled()
  const before = await ownersSide(r)
  const savedBefore = JSON.stringify(r.runtime['getWorkspaceSessionForWorktree'](r.workspace))
  const pty = r.runtime['ptysById'].get(matesTerminal.ptyId)!
  const [tabId, leafId] = matesTerminal.id.split('::')
  const adopt = {
    worktree: `id:${r.workspace}`,
    expectedTopologyRevision: r.runtime['getTerminalTopologyRevision'](r.workspace),
    claims: [
      {
        terminal: matesTerminal.terminal,
        ptyId: matesTerminal.ptyId,
        incarnationId: pty.incarnationId ?? 'unknown',
        tabId: tabId!,
        leafId: leafId!
      }
    ]
  }
  // Mate's computer may not write the host's layout; an older owner window may not take Mate's terminal.
  expect(await r.send('mate-desk', 'terminal.adoptOrphans', adopt)).toMatchObject({
    ok: false,
    error: { code: 'not_found' }
  })
  expect(await r.send('owner-desk', 'terminal.adoptOrphans', adopt)).toMatchObject({
    ok: false,
    error: { message: 'terminal_orphan_owner_mismatch' }
  })
  expect(JSON.stringify(r.runtime['getWorkspaceSessionForWorktree'](r.workspace))).toBe(savedBefore)
  expect(await ownersSide(r)).toBe(before)
})

it('ends a teammate’s terminal that exits on its own in their list alone', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  await r.reveal('owner-desk', O)
  const terminal = await openTerminal(r, 'mate-desk')
  await chatTabCommandsSettled()
  const before = await ownersSide(r)

  await r.runtime.onPtyExit(terminal.ptyId, 0)
  await chatTabCommandsSettled()
  expect(tabIds(await r.list('mate-desk'))).toEqual([])
  // Gone from their saved list too, so a restart brings back no dead tab.
  const saved = r.runtime['store']?.getWorkspaceSession?.(TEAMMATE_HOMES_SESSION_PARTITION)
  expect(JSON.stringify(saved)).not.toContain(terminal.ptyId)
  expect(await ownersSide(r)).toBe(before)
})
