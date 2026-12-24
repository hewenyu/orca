import { Copy, Flame, Play, RefreshCw, Square } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsRow, SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import type { PersonalRepoOrchestrationSnapshot } from '../../../../../preload/api/personal/personal-orchestration-bridge'
import type { PersonalWorkMode } from '../../../../../shared/personal/personal-mode-state'

export type ProjectTargetOption = {
  path: string
  label: string
}

const MODE_OPTIONS: readonly { value: PersonalWorkMode; label: string }[] = [
  { value: 'create', label: '创造模式' },
  { value: 'dev', label: '开发模式' }
]

type ProjectModeStatusGroupProps = {
  lockedRepoPath?: string
  projectOptions: readonly ProjectTargetOption[]
  effectiveRepoPath: string
  snapshot: PersonalRepoOrchestrationSnapshot | null
  loading: boolean
  mutating: boolean
  error: string | null
  onSelectRepoPath: (repoPath: string) => void
  onModeChange: (mode: PersonalWorkMode) => void
  onStartDevRun: () => void
  onFinishDevRun: () => void
  onCopyPrompt: () => void
  onRefresh: () => void
}

export function ProjectModeStatusGroup({
  lockedRepoPath,
  projectOptions,
  effectiveRepoPath,
  snapshot,
  loading,
  mutating,
  error,
  onSelectRepoPath,
  onModeChange,
  onStartDevRun,
  onFinishDevRun,
  onCopyPrompt,
  onRefresh
}: ProjectModeStatusGroupProps): React.JSX.Element {
  const activeRun = snapshot?.state.activeDevRun ?? null

  return (
    <SettingsGroup
      title={lockedRepoPath ? '项目工作模式与运行状态' : '项目编排与工作模式'}
      description="创造模式用于发散讨论和调整团队职责；开发模式由 Leader 按职责派发任务并分批验收。运行中的一线员工不会被中断。"
      action={
        snapshot ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={snapshot.hasProjectOverride ? 'secondary' : 'compactMuted'}>
              {snapshot.hasProjectOverride ? '项目自定义配置' : '继承全局默认'}
            </Badge>
            {snapshot.state.pendingHotReload ? (
              <Badge variant="compactWarning">
                <Flame className="size-3" />
                新配置待切换 (rev {snapshot.state.latestConfigRevision})
              </Badge>
            ) : null}
          </div>
        ) : null
      }
    >
      {!lockedRepoPath ? (
        <SettingsRow
          label="目标项目"
          description="选择要查看或覆盖团队配置的本地项目仓库或文件夹。"
          control={
            <Select
              value={effectiveRepoPath}
              onValueChange={onSelectRepoPath}
              disabled={projectOptions.length === 0}
            >
              <SelectTrigger size="sm" className="w-60">
                <SelectValue placeholder="请先添加本地项目" />
              </SelectTrigger>
              <SelectContent>
                {projectOptions.map((option) => (
                  <SelectItem key={option.path} value={option.path} description={option.path}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ) : null}

      <SettingsRow
        label="当前工作模式"
        description="切换当前项目的协作节奏，不影响已在执行中的一线员工。"
        control={
          <SettingsSegmentedControl
            size="sm"
            ariaLabel="当前工作模式"
            value={snapshot?.state.mode ?? 'create'}
            onChange={onModeChange}
            options={MODE_OPTIONS.map((opt) => ({
              ...opt,
              disabled: !effectiveRepoPath || mutating
            }))}
          />
        }
      />

      <SettingsRow
        label="开发 Run 与 Leader 上下文"
        description="新建 Leader 对话会自动注入当前团队职责清单；如需手动粘贴也可直接复制。"
        control={
          <div className="flex flex-wrap items-center gap-1.5">
            {activeRun ? (
              <Button
                type="button"
                size="toolbar"
                variant="outline"
                disabled={mutating}
                onClick={onFinishDevRun}
              >
                <Square className="size-3.5" />
                结束 Run
              </Button>
            ) : (
              <Button
                type="button"
                size="toolbar"
                variant="outline"
                disabled={
                  !effectiveRepoPath || mutating || !snapshot || snapshot.rosterIssues.length > 0
                }
                onClick={onStartDevRun}
              >
                <Play className="size-3.5" />
                启动开发 Run
              </Button>
            )}
            <Button
              type="button"
              size="toolbar"
              variant="outline"
              disabled={!snapshot?.leaderPrompt}
              onClick={onCopyPrompt}
            >
              <Copy className="size-3.5" />
              复制 Leader 上下文
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-toolbar"
                  variant="ghost"
                  disabled={!effectiveRepoPath || loading}
                  aria-label="刷新项目编排状态"
                  onClick={onRefresh}
                >
                  <RefreshCw className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                刷新状态
              </TooltipContent>
            </Tooltip>
          </div>
        }
      />

      {activeRun ? (
        <div data-settings-row="" className="space-y-1.5 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
            <span className="font-medium">当前 Run</span>
            <code className="font-mono text-muted-foreground">{activeRun.runId}</code>
            <Badge variant="compactMuted">rev {activeRun.appliedRevision}</Badge>
            <Badge variant="compactMuted">步骤 {activeRun.currentStepIndex + 1}</Badge>
            <span className="text-muted-foreground">
              {activeRun.inFlightWorkerDispatchIds.length > 0
                ? `运行中：${activeRun.inFlightWorkerDispatchIds.length} 位一线员工`
                : activeRun.awaitingDictatorReview
                  ? '等待 Leader 验收并派发下一批'
                  : '待派发'}
            </span>
          </div>
          {activeRun.inFlightWorkerDispatchIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeRun.inFlightWorkerDispatchIds.map((dispatchId) => (
                <Badge key={dispatchId} variant="secondary">
                  <code className="font-mono">{dispatchId}</code>
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div data-settings-row="" className="py-2.5">
          <p className="text-xs text-destructive">{error}</p>
        </div>
      ) : null}

      {snapshot?.parseError ? (
        <div data-settings-row="" className="py-2.5">
          <p className="text-xs text-destructive">
            解析 <code>.orca/orchestration.json</code> 失败：{snapshot.parseError}
          </p>
        </div>
      ) : null}

      {snapshot && snapshot.rosterIssues.length > 0 ? (
        <div data-settings-row="" className="space-y-1 py-2.5">
          {snapshot.rosterIssues.map((issue) => (
            <p key={issue} className="text-xs text-destructive">
              {issue}
            </p>
          ))}
        </div>
      ) : null}
    </SettingsGroup>
  )
}
