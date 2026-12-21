import { ipcRenderer } from 'electron'
import type {
  PersonalRepoModeState,
  PersonalWorkMode
} from '../../../shared/personal/personal-mode-state'
import type { RepoOrchestrationConfig } from '../../../shared/personal/repo-orchestration-config'

export type PersonalRepoOrchestrationSnapshot = {
  repoPath: string
  configPath: string
  config: RepoOrchestrationConfig | null
  parseError: string | null
  rosterIssues: string[]
  state: PersonalRepoModeState
  dictatorPrompt: string
}

export type SaveRepoConfigDraft = Omit<
  RepoOrchestrationConfig,
  'schemaVersion' | 'revision' | 'updatedAt'
>

export type PersonalOrchestrationApi = {
  getRepoSnapshot: (args: { repoPath: string }) => Promise<PersonalRepoOrchestrationSnapshot>
  setMode: (args: {
    repoPath: string
    mode: PersonalWorkMode
  }) => Promise<PersonalRepoOrchestrationSnapshot>
  initRepoConfig: (args: { repoPath: string }) => Promise<PersonalRepoOrchestrationSnapshot>
  saveRepoConfig: (args: {
    repoPath: string
    draft: SaveRepoConfigDraft
  }) => Promise<PersonalRepoOrchestrationSnapshot>
  startDevRun: (args: {
    repoPath: string
    runId: string
  }) => Promise<PersonalRepoOrchestrationSnapshot>
  recordBatonDispatched: (args: {
    repoPath: string
    dispatchId: string
    stepIndex?: number
  }) => Promise<PersonalRepoOrchestrationSnapshot>
  finishDevRun: (args: { repoPath: string }) => Promise<PersonalRepoOrchestrationSnapshot>
  onRepoStateChanged: (
    listener: (payload: { repoPath: string; state: PersonalRepoModeState }) => void
  ) => () => void
}

export const personalOrchestrationApi: PersonalOrchestrationApi = {
  getRepoSnapshot: (args) => ipcRenderer.invoke('personal:getRepoSnapshot', args),
  setMode: (args) => ipcRenderer.invoke('personal:setMode', args),
  initRepoConfig: (args) => ipcRenderer.invoke('personal:initRepoConfig', args),
  saveRepoConfig: (args) => ipcRenderer.invoke('personal:saveRepoConfig', args),
  startDevRun: (args) => ipcRenderer.invoke('personal:startDevRun', args),
  recordBatonDispatched: (args) => ipcRenderer.invoke('personal:recordBatonDispatched', args),
  finishDevRun: (args) => ipcRenderer.invoke('personal:finishDevRun', args),
  onRepoStateChanged: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { repoPath: string; state: PersonalRepoModeState }
    ) => listener(payload)
    ipcRenderer.on('personal:repoStateChanged', handler)
    return () => {
      ipcRenderer.removeListener('personal:repoStateChanged', handler)
    }
  }
}
