import { resolve } from 'node:path'
import { BrowserWindow, ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import {
  personalOrchestrationService,
  type SaveRepoConfigDraft,
  type SaveRepoSlotsInput
} from '../../personal/personal-orchestration-service'
import type { PersonalWorkMode } from '../../../shared/personal/personal-mode-state'

let unsubscribeBroadcast: (() => void) | null = null

function assertRegisteredRepoPath(store: Store, rawRepoPath: string): string {
  const candidate = resolve(rawRepoPath)
  const matchedRepo = store.getRepos().find((repo) => resolve(repo.path) === candidate)
  if (matchedRepo) {
    return matchedRepo.path
  }
  const matchedFolder = store
    .getFolderWorkspaces?.()
    .find((folder) => resolve(folder.folderPath) === candidate)
  if (matchedFolder) {
    return matchedFolder.folderPath
  }
  throw new Error(`Unauthorized repository path for Sunshine orchestration: ${candidate}`)
}

export function registerPersonalOrchestrationHandlers(store: Store): void {
  const getSlots = () => store.getSettings().personalAgentSlots

  if (!unsubscribeBroadcast) {
    unsubscribeBroadcast = personalOrchestrationService.onStateChanged((repoPath, state) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('personal:repoStateChanged', { repoPath, state })
        }
      }
    })
  }

  ipcMain.handle('personal:getRepoSnapshot', (_event, args: { repoPath: string }) =>
    personalOrchestrationService.getRepoSnapshot(
      assertRegisteredRepoPath(store, args.repoPath),
      getSlots()
    )
  )

  ipcMain.handle('personal:getEffectiveRoster', (_event, args: { repoPath?: string | null }) => {
    const repoPath = args?.repoPath ? assertRegisteredRepoPath(store, args.repoPath) : null
    return personalOrchestrationService.getEffectiveRoster(repoPath, getSlots())
  })

  ipcMain.handle('personal:setMode', (_event, args: { repoPath: string; mode: PersonalWorkMode }) =>
    personalOrchestrationService.setMode(
      assertRegisteredRepoPath(store, args.repoPath),
      args.mode,
      getSlots()
    )
  )

  ipcMain.handle('personal:initRepoConfig', (_event, args: { repoPath: string }) =>
    personalOrchestrationService.initRepoConfig(
      assertRegisteredRepoPath(store, args.repoPath),
      getSlots()
    )
  )

  ipcMain.handle(
    'personal:saveRepoConfig',
    (_event, args: { repoPath: string; draft: SaveRepoConfigDraft }) =>
      personalOrchestrationService.saveRepoConfig(
        assertRegisteredRepoPath(store, args.repoPath),
        args.draft,
        getSlots()
      )
  )

  ipcMain.handle(
    'personal:saveRepoSlots',
    (_event, args: { repoPath: string } & SaveRepoSlotsInput) =>
      personalOrchestrationService.saveRepoSlots(
        assertRegisteredRepoPath(store, args.repoPath),
        { slots: args.slots, ...(args.workflow ? { workflow: args.workflow } : {}) },
        getSlots()
      )
  )

  ipcMain.handle('personal:resetRepoConfig', (_event, args: { repoPath: string }) =>
    personalOrchestrationService.resetRepoConfig(
      assertRegisteredRepoPath(store, args.repoPath),
      getSlots()
    )
  )

  ipcMain.handle('personal:startDevRun', (_event, args: { repoPath: string; runId: string }) =>
    personalOrchestrationService.startDevRun(
      assertRegisteredRepoPath(store, args.repoPath),
      args.runId,
      getSlots()
    )
  )

  ipcMain.handle(
    'personal:recordBatonDispatched',
    (_event, args: { repoPath: string; dispatchId: string; stepIndex?: number }) =>
      personalOrchestrationService.recordBatonDispatched(
        assertRegisteredRepoPath(store, args.repoPath),
        args.dispatchId,
        args.stepIndex,
        getSlots()
      )
  )

  ipcMain.handle('personal:finishDevRun', (_event, args: { repoPath: string }) =>
    personalOrchestrationService.finishDevRun(
      assertRegisteredRepoPath(store, args.repoPath),
      getSlots()
    )
  )
}
