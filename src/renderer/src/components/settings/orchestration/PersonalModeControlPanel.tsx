import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { PersonalRepoOrchestrationSnapshot } from '../../../../../preload/api/personal/personal-orchestration-bridge'
import type { PersonalWorkMode } from '../../../../../shared/personal/personal-mode-state'
import type { NormalizedAgentSlot } from '../../../../../shared/personal/agent-slots'
import { InheritedRosterSummary } from './InheritedRosterSummary'
import { ProjectModeStatusGroup, type ProjectTargetOption } from './ProjectModeStatusGroup'
import { ProjectOverrideRosterSection } from './ProjectOverrideRosterSection'

type PersonalModeControlPanelProps = {
  /** Locks the panel to a specific project/repo path (used inside Project Settings). */
  lockedRepoPath?: string
}

export function PersonalModeControlPanel({
  lockedRepoPath
}: PersonalModeControlPanelProps): React.JSX.Element {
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

  const runMutation = async (
    targetRepoPath: string,
    task: () => Promise<PersonalRepoOrchestrationSnapshot>,
    onSuccess: (next: PersonalRepoOrchestrationSnapshot) => void
  ): Promise<void> => {
    const seq = ++loadSeqRef.current
    setMutating(true)
    try {
      const next = await task()
      if (seq !== loadSeqRef.current || activeRequestRepoRef.current !== targetRepoPath) {
        return
      }
      applySnapshot(targetRepoPath, next)
      onSuccess(next)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setMutating(false)
    }
  }

  const handleModeChange = (mode: PersonalWorkMode): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    if (!targetRepoPath || !window.api?.personal) {
      return
    }
    void runMutation(
      targetRepoPath,
      () => window.api.personal.setMode({ repoPath: targetRepoPath, mode }),
      () =>
        toast.success(
          mode === 'create' ? '已切换至创造模式（Create Mode）' : '已切换至开发模式（Dev Mode）'
        )
    )
  }

  const handleCustomizeProject = (): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    if (!targetRepoPath || !window.api?.personal) {
      return
    }
    void runMutation(
      targetRepoPath,
      () => window.api.personal.initRepoConfig({ repoPath: targetRepoPath }),
      () => toast.success('已为此项目创建自定义团队配置（.orca/orchestration.json）')
    )
  }

  const handleSaveProjectSlots = (nextSlots: NormalizedAgentSlot[]): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    if (!targetRepoPath || !snapshot || !window.api?.personal) {
      return
    }
    void runMutation(
      targetRepoPath,
      () =>
        window.api.personal.saveRepoSlots({
          repoPath: targetRepoPath,
          slots: nextSlots,
          ...(snapshot.config?.workflow ? { workflow: snapshot.config.workflow } : {})
        }),
      (next) => {
        toast.success(
          next.state.pendingHotReload
            ? `已保存项目团队配置 rev ${next.config?.revision}（运行中的一线员工不会中断，当前批次完成后自动生效）`
            : `已保存项目团队配置（rev ${next.config?.revision}）`
        )
      }
    )
  }

  const handleResetToGlobal = (): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    if (!targetRepoPath || !window.api?.personal) {
      return
    }
    void runMutation(
      targetRepoPath,
      () => window.api.personal.resetRepoConfig({ repoPath: targetRepoPath }),
      () => toast.success('已移除项目自定义配置，恢复继承全局默认团队')
    )
  }

  const handleStartDevRun = (): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    if (!targetRepoPath || !window.api?.personal) {
      return
    }
    void runMutation(
      targetRepoPath,
      () =>
        window.api.personal.startDevRun({
          repoPath: targetRepoPath,
          runId: `dev_${Date.now()}`
        }),
      () => toast.success('已启动开发模式 Run（由 Leader 统筹派活与验收）')
    )
  }

  const handleFinishDevRun = (): void => {
    const targetRepoPath = loadedRegisteredRepoPath
    if (!targetRepoPath || !window.api?.personal) {
      return
    }
    void runMutation(
      targetRepoPath,
      () => window.api.personal.finishDevRun({ repoPath: targetRepoPath }),
      () => toast.success('已结束当前开发模式 Run')
    )
  }

  const handleCopyPrompt = (): void => {
    const prompt = snapshot?.leaderPrompt || snapshot?.dictatorPrompt
    if (!prompt) {
      return
    }
    void navigator.clipboard
      .writeText(prompt)
      .then(() => toast.success('已复制 Leader 上下文（打开 Leader 对话时也会自动注入）'))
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
