import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Flame, Play, RefreshCw, Save, Sparkles, Square } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { PersonalRepoOrchestrationSnapshot } from '../../../../../preload/api/personal/personal-orchestration-bridge'
import type { PersonalWorkMode } from '../../../../../shared/personal/personal-mode-state'
import { RepoOrchestrationConfigSchema } from '../../../../../shared/personal/repo-orchestration-config'

function serializeDraft(snapshot: PersonalRepoOrchestrationSnapshot): string {
  if (!snapshot.config) {
    return ''
  }
  return JSON.stringify(
    {
      dictatorSlotId: snapshot.config.dictatorSlotId,
      workerBindings: snapshot.config.workerBindings,
      workflow: snapshot.config.workflow
    },
    null,
    2
  )
}

export function PersonalModeControlPanel(): React.JSX.Element {
  const repos = useAppStoreKey('repos')
  const [selectedRepoPath, setSelectedRepoPath] = useState<string>('')
  const [snapshot, setSnapshot] = useState<PersonalRepoOrchestrationSnapshot | null>(null)
  const [editorText, setEditorText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lastSavedTextRef = useRef('')
  const editorTextRef = useRef('')
  editorTextRef.current = editorText

  const effectiveRepoPath = selectedRepoPath || repos[0]?.path || ''
  const isDirty = editorText !== lastSavedTextRef.current

  const applySnapshot = useCallback(
    (next: PersonalRepoOrchestrationSnapshot, preserveDirtyDraft: boolean): void => {
      setSnapshot(next)
      const nextSerialized = serializeDraft(next)
      const dirtyNow = editorTextRef.current !== lastSavedTextRef.current
      if (!preserveDirtyDraft || !dirtyNow) {
        setEditorText(nextSerialized)
        lastSavedTextRef.current = nextSerialized
      }
    },
    []
  )

  const loadSnapshot = useCallback(
    async (repoPath: string, preserveDirtyDraft = false): Promise<void> => {
      if (!repoPath || !window.api?.personal) {
        return
      }
      setLoading(true)
      setError(null)
      try {
        const next = await window.api.personal.getRepoSnapshot({ repoPath })
        applySnapshot(next, preserveDirtyDraft)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    [applySnapshot]
  )

  useEffect(() => {
    if (effectiveRepoPath) {
      void loadSnapshot(effectiveRepoPath, false)
    }
  }, [effectiveRepoPath, loadSnapshot])

  useEffect(() => {
    if (!window.api?.personal || !effectiveRepoPath) {
      return
    }
    return window.api.personal.onRepoStateChanged(({ repoPath }) => {
      if (repoPath === effectiveRepoPath) {
        // Preserve unsaved user edits in the JSON editor during live baton state updates.
        void loadSnapshot(effectiveRepoPath, true)
      }
    })
  }, [effectiveRepoPath, loadSnapshot])

  const handleModeChange = async (mode: PersonalWorkMode): Promise<void> => {
    if (!effectiveRepoPath || !window.api?.personal) {
      return
    }
    try {
      const next = await window.api.personal.setMode({ repoPath: effectiveRepoPath, mode })
      applySnapshot(next, true)
      toast.success(
        mode === 'create' ? '已切换至创造模式（Create Mode）' : '已切换至开发模式（Dev Mode）'
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleInitConfig = async (): Promise<void> => {
    if (!effectiveRepoPath || !window.api?.personal) {
      return
    }
    try {
      const next = await window.api.personal.initRepoConfig({ repoPath: effectiveRepoPath })
      applySnapshot(next, false)
      toast.success('已在目标仓库创建 .orca/orchestration.json')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleSaveConfig = async (): Promise<void> => {
    if (!effectiveRepoPath || !window.api?.personal) {
      return
    }
    try {
      const parsed = JSON.parse(editorText)
      RepoOrchestrationConfigSchema.parse({
        schemaVersion: 1,
        revision: (snapshot?.config?.revision ?? 0) + 1,
        updatedAt: new Date().toISOString(),
        ...parsed
      })
      const next = await window.api.personal.saveRepoConfig({
        repoPath: effectiveRepoPath,
        draft: parsed
      })
      applySnapshot(next, false)
      toast.success(
        next.state.pendingHotReload
          ? `已保存 rev ${next.config?.revision}（热修改已排队，当前波次在途一线节点全部交回后自动按新架构生效）`
          : `已保存 .orca/orchestration.json（rev ${next.config?.revision}）`
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleStartDevRun = async (): Promise<void> => {
    if (!effectiveRepoPath || !window.api?.personal) {
      return
    }
    try {
      const next = await window.api.personal.startDevRun({
        repoPath: effectiveRepoPath,
        runId: `dev_${Date.now()}`
      })
      applySnapshot(next, true)
      toast.success('已启动开发模式独裁者盯盘 Run')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleFinishDevRun = async (): Promise<void> => {
    if (!effectiveRepoPath || !window.api?.personal) {
      return
    }
    try {
      const next = await window.api.personal.finishDevRun({ repoPath: effectiveRepoPath })
      applySnapshot(next, true)
      toast.success('已结束当前开发模式 Run')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCopyPrompt = async (): Promise<void> => {
    if (!snapshot?.dictatorPrompt) {
      return
    }
    await navigator.clipboard.writeText(snapshot.dictatorPrompt)
    toast.success('已复制独裁者上下文提示词（含槽位偏好与 .orca/ 流程）')
  }

  return (
    <div className="space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-foreground">
            创造模式 / 开发模式与仓库内 `.orca/` 编排配置
          </h3>
          <p className="text-xs text-muted-foreground">
            创造模式用于发散沟通与定制组织流程并保存到目标仓库
            `.orca/orchestration.json`；开发模式读取该配置并由独裁者统筹一线节点并逐波验收。运行中途切回创造模式修改不会强杀正在执行的一线节点，当前波次在途一线节点全部交回后自动按新架构生效。
          </p>
        </div>
        {snapshot ? (
          <div className="flex items-center gap-1.5">
            <Badge variant={snapshot.state.mode === 'create' ? 'default' : 'secondary'}>
              {snapshot.state.mode === 'create' ? '创造模式' : '开发模式'}
            </Badge>
            {snapshot.state.pendingHotReload ? (
              <Badge variant="destructive">
                <Flame className="size-3" />
                热修改待交接生效 (rev {snapshot.state.latestConfigRevision})
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={effectiveRepoPath}
          onValueChange={setSelectedRepoPath}
          disabled={repos.length === 0}
        >
          <SelectTrigger className="min-w-[240px]">
            <SelectValue placeholder="请先添加本地项目仓库" />
          </SelectTrigger>
          <SelectContent>
            {repos.map((repo) => (
              <SelectItem key={repo.id} value={repo.path}>
                {repo.displayName} ({repo.path})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          size="sm"
          variant={snapshot?.state.mode === 'create' ? 'default' : 'outline'}
          disabled={!effectiveRepoPath}
          onClick={() => void handleModeChange('create')}
        >
          <Sparkles className="mr-1 size-3.5" />
          创造模式
        </Button>
        <Button
          type="button"
          size="sm"
          variant={snapshot?.state.mode === 'dev' ? 'default' : 'outline'}
          disabled={!effectiveRepoPath}
          onClick={() => void handleModeChange('dev')}
        >
          <Play className="mr-1 size-3.5" />
          开发模式
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!effectiveRepoPath || loading}
          onClick={() => void loadSnapshot(effectiveRepoPath, false)}
        >
          <RefreshCw className="mr-1 size-3.5" />
          刷新
        </Button>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {snapshot?.parseError ? (
        <p className="text-xs text-destructive">
          解析 `.orca/orchestration.json` 失败：{snapshot.parseError}
        </p>
      ) : null}
      {snapshot && snapshot.rosterIssues.length > 0 ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive space-y-1">
          {snapshot.rosterIssues.map((issue) => (
            <div key={issue}>{issue}</div>
          ))}
        </div>
      ) : null}

      {snapshot ? (
        <div className="space-y-3 rounded-lg border border-border bg-card/50 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              配置文件：<code>{snapshot.configPath}</code>
              {snapshot.config ? `（rev ${snapshot.config.revision}）` : '（尚未初始化）'}
              {isDirty ? ' · 未保存草稿' : ''}
            </span>
            <div className="flex items-center gap-1.5">
              {!snapshot.config && !snapshot.parseError ? (
                <Button type="button" size="sm" onClick={() => void handleInitConfig()}>
                  初始化 `.orca/orchestration.json`
                </Button>
              ) : null}
              {snapshot.config && !snapshot.state.activeDevRun ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={snapshot.rosterIssues.length > 0}
                  onClick={() => void handleStartDevRun()}
                >
                  <Play className="mr-1 size-3.5" />
                  启动开发 Run
                </Button>
              ) : null}
              {snapshot.state.activeDevRun ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleFinishDevRun()}
                >
                  <Square className="mr-1 size-3.5" />
                  结束 Run ({snapshot.state.activeDevRun.runId})
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopyPrompt()}
              >
                <Copy className="mr-1 size-3.5" />
                复制独裁者上下文
              </Button>
            </div>
          </div>

          {snapshot.state.activeDevRun
            ? (() => {
                const run = snapshot.state.activeDevRun
                const inFlightIds =
                  run.inFlightWorkerDispatchIds.length > 0
                    ? run.inFlightWorkerDispatchIds
                    : run.inFlightWorkerDispatchId
                      ? [run.inFlightWorkerDispatchId]
                      : []
                return (
                  <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-foreground space-y-1.5">
                    <div>
                      当前 Run：<code>{run.runId}</code> · 生效版本 rev {run.appliedRevision} ·
                      当前步骤序号 {run.currentStepIndex + 1} ·{' '}
                      {inFlightIds.length > 0
                        ? `正在并行执行 ${inFlightIds.length} 个在途一线节点`
                        : run.awaitingDictatorReview
                          ? '等待独裁者验收并派发下一波次'
                          : '待派发'}
                    </div>
                    {inFlightIds.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                        <span>在途一线 Dispatch（{inFlightIds.length}）：</span>
                        {inFlightIds.map((dispatchId) => (
                          <Badge key={dispatchId} variant="secondary">
                            <code>{dispatchId}</code>
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })()
            : null}

          {snapshot.config || snapshot.parseError ? (
            <div className="space-y-2">
              <Textarea
                variant="code"
                rows={12}
                value={editorText}
                onChange={(e) => setEditorText(e.target.value)}
              />
              <div className="flex justify-end">
                <Button type="button" size="sm" onClick={() => void handleSaveConfig()}>
                  <Save className="mr-1 size-3.5" />
                  保存到 `.orca/orchestration.json`
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
