import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { PersonalRepoOrchestrationSnapshot } from '../../../../../preload/api/personal/personal-orchestration-bridge'
import type { PersonalWorkMode } from '../../../../../shared/personal/personal-mode-state'
import type { NormalizedAgentSlot } from '../../../../../shared/personal/agent-slots'
import { InheritedRosterSummary } from './InheritedRosterSummary'
import { ProjectModeStatusGroup, type ProjectTargetOption } from './ProjectModeStatusGroup'
import { ProjectOverrideRosterSection } from './ProjectOverrideRosterSection'

type PersonalApi = NonNullable<Window['api']['personal']>

type PersonalModeControlPanelProps = {
  lockedRepoPath?: string
}

export function PersonalModeControlPanel({
  lockedRepoPath
}: PersonalModeControlPanelProps): React.JSX.Element {
  const t = useTranslate()
  const repos = useAppStoreKey('repos')
  const folderWorkspaces = useAppStoreKey('folderWorkspaces')
  const personalAgentSlots = useAppStoreKey('settings', (state) => state?.personalAgentSlots)

  const projectOptions = useMemo<ProjectTargetOption[]>(() => {
    const byPath = new Map<string, ProjectTargetOption>()
    for (const repo of repos) {
      if (repo.path && !byPath.has(repo.path)) {
        byPath.set(repo.path, { path: repo.path, label: repo.displayName || repo.path })
      }
    }
    for (const folder of folderWorkspaces) {
      if (folder.folderPath && !byPath.has(folder.folderPath)) {
        byPath.set(folder.folderPath, {
          path: folder.folderPath,
          label: folder.name || folder.folderPath
        })
      }
    }
    return [...byPath.values()]
  }, [repos, folderWorkspaces])

  const [selectedRepoPath, setSelectedRepoPath] = useState('')
  const [loaded, setLoaded] = useState<{
    registeredRepoPath: string
    snapshot: PersonalRepoOrchestrationSnapshot
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canonicalRepoPathRef = useRef('')
  const activeRequestRepoRef = useRef('')
  const loadSeqRef = useRef(0)

  const snapshot = loaded?.snapshot ?? null
  const loadedRegisteredRepoPath = loaded?.registeredRepoPath ?? null
  const effectiveRepoPath = lockedRepoPath || selectedRepoPath || projectOptions[0]?.path || ''

  const applySnapshot = useCallback(
    (registeredRepoPath: string, next: PersonalRepoOrchestrationSnapshot): void => {
      canonicalRepoPathRef.current = next.repoPath
      setLoaded({ registeredRepoPath, snapshot: next })
    },
    []
  )

  const loadSnapshot = useCallback(
    async (repoPath: string): Promise<void> => {
      if (!repoPath || !window.api?.personal) {
        return
      }
      const seq = ++loadSeqRef.current
      setLoading(true)
      setError(null)
      try {
        const next = await window.api.personal.getRepoSnapshot({ repoPath })
        if (seq !== loadSeqRef.current || activeRequestRepoRef.current !== repoPath) {
          return
        }
        applySnapshot(repoPath, next)
      } catch (err) {
        if (seq !== loadSeqRef.current || activeRequestRepoRef.current !== repoPath) {
          return
        }
        canonicalRepoPathRef.current = ''
        setLoaded(null)
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false)
        }
      }
    },
    [applySnapshot]
  )

  useEffect(() => {
    activeRequestRepoRef.current = effectiveRepoPath
    canonicalRepoPathRef.current = ''
    setLoaded(null)
    setError(null)
    if (effectiveRepoPath) {
      void loadSnapshot(effectiveRepoPath)
    }
  }, [effectiveRepoPath, loadSnapshot])

  const prevGlobalSlotsRef = useRef(personalAgentSlots)

  useEffect(() => {
    if (prevGlobalSlotsRef.current === personalAgentSlots) {
      return
    }
    prevGlobalSlotsRef.current = personalAgentSlots
    if (effectiveRepoPath) {
      void loadSnapshot(effectiveRepoPath)
    }
  }, [personalAgentSlots, effectiveRepoPath, loadSnapshot])

  useEffect(() => {
    if (!window.api?.personal || !effectiveRepoPath) {
      return
    }
    return window.api.personal.onRepoStateChanged(({ repoPath }) => {
      if (repoPath === effectiveRepoPath || repoPath === canonicalRepoPathRef.current) {
        void loadSnapshot(effectiveRepoPath)
      }
    })
  }, [effectiveRepoPath, loadSnapshot])

  const runMutation = (
    task: (api: PersonalApi, repoPath: string) => Promise<PersonalRepoOrchestrationSnapshot>,
    onSuccess: (next: PersonalRepoOrchestrationSnapshot) => void
  ): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    const api = window.api?.personal
    if (!targetRepoPath || !api) {
      return
    }
    const seq = ++loadSeqRef.current
    setMutating(true)
    void task(api, targetRepoPath)
      .then((next) => {
        if (seq !== loadSeqRef.current || activeRequestRepoRef.current !== targetRepoPath) {
          return
        }
        applySnapshot(targetRepoPath, next)
        onSuccess(next)
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        setMutating(false)
      })
  }

  const handleModeChange = (mode: PersonalWorkMode): void => {
    runMutation(
      (api, repoPath) => api.setMode({ repoPath, mode }),
      () =>
        toast.success(
          mode === 'create'
            ? t(
                'settings.personalOrchestration.toasts.switchedToCreateMode',
                'Switched to Create Mode'
              )
            : t('settings.personalOrchestration.toasts.switchedToDevMode', 'Switched to Dev Mode')
        )
    )
  }

  const handleCustomizeProject = (): void => {
    runMutation(
      (api, repoPath) => api.initRepoConfig({ repoPath }),
      () =>
        toast.success(
          t(
            'settings.personalOrchestration.toasts.createdProjectConfig',
            'Created custom project team config (.orca/orchestration.json)'
          )
        )
    )
  }

  const handleSaveProjectSlots = (nextSlots: NormalizedAgentSlot[]): void => {
    if (!snapshot) {
      return
    }
    const workflow = snapshot.config?.workflow
    runMutation(
      (api, repoPath) =>
        api.saveRepoSlots({ repoPath, slots: nextSlots, ...(workflow ? { workflow } : {}) }),
      (next) => {
        const revision = next.config?.revision ?? 0
        toast.success(
          next.state.pendingHotReload
            ? t(
                'settings.personalOrchestration.toasts.savedProjectConfigPendingReload',
                'Saved project team config rev {{revision}} (running frontline workers will not be interrupted; changes apply after the current batch finishes)',
                { revision }
              )
            : t(
                'settings.personalOrchestration.toasts.savedProjectConfig',
                'Saved project team config (rev {{revision}})',
                { revision }
              )
        )
      }
    )
  }

  const handleResetToGlobal = (): void => {
    runMutation(
      (api, repoPath) => api.resetRepoConfig({ repoPath }),
      () =>
        toast.success(
          t(
            'settings.personalOrchestration.toasts.resetToGlobal',
            'Removed project override and restored global default team'
          )
        )
    )
  }

  const handleStartDevRun = (): void => {
    runMutation(
      (api, repoPath) => api.startDevRun({ repoPath, runId: `dev_${Date.now()}` }),
      () =>
        toast.success(
          t(
            'settings.personalOrchestration.toasts.startedDevRun',
            'Started Dev Mode Run (coordinated and reviewed by the Leader)'
          )
        )
    )
  }

  const handleFinishDevRun = (): void => {
    runMutation(
      (api, repoPath) => api.finishDevRun({ repoPath }),
      () =>
        toast.success(
          t('settings.personalOrchestration.toasts.finishedDevRun', 'Ended current Dev Mode Run')
        )
    )
  }

  const handleCopyPrompt = (): void => {
    const prompt = snapshot?.leaderPrompt || snapshot?.dictatorPrompt
    if (!prompt) {
      return
    }
    void navigator.clipboard
      .writeText(prompt)
      .then(() =>
        toast.success(
          t(
            'settings.personalOrchestration.toasts.copiedLeaderPrompt',
            'Copied Leader context (also injected automatically when opening a Leader chat)'
          )
        )
      )
  }

  return (
    <div className="space-y-6">
      <ProjectModeStatusGroup
        lockedRepoPath={lockedRepoPath}
        projectOptions={projectOptions}
        effectiveRepoPath={effectiveRepoPath}
        snapshot={snapshot}
        loading={loading}
        mutating={mutating}
        error={error}
        onSelectRepoPath={setSelectedRepoPath}
        onModeChange={handleModeChange}
        onStartDevRun={handleStartDevRun}
        onFinishDevRun={handleFinishDevRun}
        onCopyPrompt={handleCopyPrompt}
        onRefresh={() => void loadSnapshot(effectiveRepoPath)}
      />

      {snapshot && !snapshot.hasProjectOverride ? (
        <InheritedRosterSummary
          roster={snapshot.effectiveRoster}
          busy={mutating}
          onCustomize={handleCustomizeProject}
        />
      ) : null}

      {snapshot && snapshot.hasProjectOverride ? (
        <ProjectOverrideRosterSection
          snapshot={snapshot}
          busy={mutating}
          onSaveSlots={handleSaveProjectSlots}
          onResetToGlobal={handleResetToGlobal}
        />
      ) : null}
    </div>
  )
}
