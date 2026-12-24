import { ipcRenderer } from 'electron'
import type { AgentSlotInput } from '../../../shared/personal/agent-slots'
import type {
  PersonalRepoModeState,
  PersonalWorkMode
} from '../../../shared/personal/personal-mode-state'
import type {
  EffectiveOrchestrationRoster,
  RepoOrchestrationConfig,
  RepoOrchestrationConfigDraft,
  RepoWorkflowStep
} from '../../../shared/personal/repo-orchestration-config'

export type PersonalRepoOrchestrationSnapshot = {
  repoPath: string
  configPath: string
  config: RepoOrchestrationConfig | null
  hasProjectOverride: boolean
  effectiveRoster: EffectiveOrchestrationRoster
  parseError: string | null
  rosterIssues: string[]
  state: PersonalRepoModeState
  leaderPrompt: string
  /** @deprecated Alias of `leaderPrompt` for backward compatibility. */
  dictatorPrompt: string
}

export type SaveRepoConfigDraft = RepoOrchestrationConfigDraft

export type SaveRepoSlotsArgs = {
  repoPath: string
  slots: readonly AgentSlotInput[]
  workflow?: readonly RepoWorkflowStep[]
}

export type PersonalOrchestrationApi = {
  getRepoSnapshot: (args: { repoPath: string }) => Promise<PersonalRepoOrchestrationSnapshot>
  getEffectiveRoster: (args: { repoPath?: string | null }) => Promise<EffectiveOrchestrationRoster>
  setMode: (args: {
    repoPath: string
    mode: PersonalWorkMode
  }) => Promise<PersonalRepoOrchestrationSnapshot>
  initRepoConfig: (args: { repoPath: string }) => Promise<PersonalRepoOrchestrationSnapshot>
  saveRepoConfig: (args: {
    repoPath: string
    draft: SaveRepoConfigDraft
  }) => Promise<PersonalRepoOrchestrationSnapshot>
  saveRepoSlots: (args: SaveRepoSlotsArgs) => Promise<PersonalRepoOrchestrationSnapshot>
  resetRepoConfig: (args: { repoPath: string }) => Promise<PersonalRepoOrchestrationSnapshot>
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
  getEffectiveRoster: (args) => ipcRenderer.invoke('personal:getEffectiveRoster', args),
  setMode: (args) => ipcRenderer.invoke('personal:setMode', args),
  initRepoConfig: (args) => ipcRenderer.invoke('personal:initRepoConfig', args),
  saveRepoConfig: (args) => ipcRenderer.invoke('personal:saveRepoConfig', args),
  saveRepoSlots: (args) => ipcRenderer.invoke('personal:saveRepoSlots', args),
  resetRepoConfig: (args) => ipcRenderer.invoke('personal:resetRepoConfig', args),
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
