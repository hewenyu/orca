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
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsRow, SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import type { PersonalRepoOrchestrationSnapshot } from '../../../../../preload/api/personal/personal-orchestration-bridge'
import type { PersonalWorkMode } from '../../../../../shared/personal/personal-mode-state'

export type ProjectTargetOption = {
  path: string
  label: string
}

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
  const t = useTranslate()
  const activeRun = snapshot?.state.activeDevRun ?? null
  const modeDisabled = !effectiveRepoPath || mutating
  const modeOptions: { value: PersonalWorkMode; label: string; disabled: boolean }[] = [
    {
      value: 'create',
      label: t('settings.personalOrchestration.modeStatus.createMode', 'Create Mode'),
      disabled: modeDisabled
    },
    {
      value: 'dev',
      label: t('settings.personalOrchestration.modeStatus.devMode', 'Dev Mode'),
      disabled: modeDisabled
    }
  ]
  const workModeLabel = t(
    'settings.personalOrchestration.modeStatus.workModeLabel',
    'Current work mode'
  )
  const groupTitle = lockedRepoPath
    ? t('settings.personalOrchestration.modeStatus.lockedTitle', 'Project Work Mode & Run Status')
    : t('settings.personalOrchestration.modeStatus.title', 'Project Orchestration & Work Mode')
  const overrideBadgeLabel = snapshot?.hasProjectOverride
    ? t('settings.personalOrchestration.modeStatus.projectOverrideBadge', 'Project override')
    : t('settings.personalOrchestration.modeStatus.inheritedBadge', 'Inherits global default')
  const activeRunStatusText = !activeRun
    ? null
    : activeRun.inFlightWorkerDispatchIds.length > 0
      ? t(
          'settings.personalOrchestration.modeStatus.runningWorkers',
          'Running: {{count}} frontline workers',
          {
            count: activeRun.inFlightWorkerDispatchIds.length,
            defaultValue_one: 'Running: {{count}} frontline worker'
          }
        )
      : activeRun.awaitingDictatorReview
        ? t(
            'settings.personalOrchestration.modeStatus.awaitingLeaderReview',
            'Awaiting Leader review and next dispatch'
          )
        : t('settings.personalOrchestration.modeStatus.readyToDispatch', 'Ready to dispatch')

  return (
    <SettingsGroup
      title={groupTitle}
      description={t(
        'settings.personalOrchestration.modeStatus.description',
        'Create Mode is for brainstorming and tuning team responsibilities; Dev Mode lets the Leader dispatch work and review deliverables in batches. Running frontline workers are never interrupted.'
      )}
      action={
        snapshot ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={snapshot.hasProjectOverride ? 'secondary' : 'compactMuted'}>
              {overrideBadgeLabel}
            </Badge>
            {snapshot.state.pendingHotReload ? (
              <Badge variant="compactWarning">
                <Flame className="size-3" />
                {t(
                  'settings.personalOrchestration.modeStatus.pendingHotReload',
                  'New config pending (rev {{revision}})',
                  { revision: snapshot.state.latestConfigRevision }
                )}
              </Badge>
            ) : null}
          </div>
        ) : null
      }
    >
      {!lockedRepoPath ? (
        <SettingsRow
          label={t(
            'settings.personalOrchestration.modeStatus.targetProjectLabel',
            'Target project'
          )}
          description={t(
            'settings.personalOrchestration.modeStatus.targetProjectDesc',
            'Select a local repository or folder to view or override its team config.'
          )}
          control={
            <Select
              value={effectiveRepoPath}
              onValueChange={onSelectRepoPath}
              disabled={projectOptions.length === 0}
            >
              <SelectTrigger size="sm" className="w-60">
                <SelectValue
                  placeholder={t(
                    'settings.personalOrchestration.modeStatus.targetProjectPlaceholder',
                    'Add a local project first'
                  )}
                />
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
        label={workModeLabel}
        description={t(
          'settings.personalOrchestration.modeStatus.workModeDesc',
          'Switch the collaboration cadence for this project without interrupting running frontline workers.'
        )}
        control={
          <SettingsSegmentedControl
            size="sm"
            ariaLabel={workModeLabel}
            value={snapshot?.state.mode ?? 'create'}
            onChange={onModeChange}
            options={modeOptions}
          />
        }
      />

      <SettingsRow
        label={t(
          'settings.personalOrchestration.modeStatus.devRunLabel',
          'Dev Run & Leader context'
        )}
        description={t(
          'settings.personalOrchestration.modeStatus.devRunDesc',
          'New Leader chats inject the current team responsibilities automatically; copy it here if you need to paste it manually.'
        )}
        control={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="toolbar"
              variant="outline"
              disabled={
                activeRun
                  ? mutating
                  : !effectiveRepoPath || mutating || !snapshot || snapshot.rosterIssues.length > 0
              }
              onClick={activeRun ? onFinishDevRun : onStartDevRun}
            >
              {activeRun ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
              {activeRun
                ? t('settings.personalOrchestration.modeStatus.endRunButton', 'End Run')
                : t('settings.personalOrchestration.modeStatus.startRunButton', 'Start Dev Run')}
            </Button>
            <Button
              type="button"
              size="toolbar"
              variant="outline"
              disabled={!snapshot?.leaderPrompt}
              onClick={onCopyPrompt}
            >
              <Copy className="size-3.5" />
              {t(
                'settings.personalOrchestration.modeStatus.copyLeaderContextButton',
                'Copy Leader Context'
              )}
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-toolbar"
                  variant="ghost"
                  disabled={!effectiveRepoPath || loading}
                  aria-label={t(
                    'settings.personalOrchestration.modeStatus.refreshAriaLabel',
                    'Refresh project orchestration status'
                  )}
                  onClick={onRefresh}
                >
                  <RefreshCw className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {t('settings.personalOrchestration.modeStatus.refreshTooltip', 'Refresh status')}
              </TooltipContent>
            </Tooltip>
          </div>
        }
      />

      {activeRun ? (
        <div data-settings-row="" className="space-y-1.5 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
            <span className="font-medium">
              {t('settings.personalOrchestration.modeStatus.currentRunLabel', 'Current Run')}
            </span>
            <code className="font-mono text-muted-foreground">{activeRun.runId}</code>
            <Badge variant="compactMuted">
              {t('settings.personalOrchestration.modeStatus.revisionBadge', 'rev {{revision}}', {
                revision: activeRun.appliedRevision
              })}
            </Badge>
            <Badge variant="compactMuted">
              {t('settings.personalOrchestration.modeStatus.stepBadge', 'Step {{step}}', {
                step: activeRun.currentStepIndex + 1
              })}
            </Badge>
            <span className="text-muted-foreground">{activeRunStatusText}</span>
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
            {t(
              'settings.personalOrchestration.modeStatus.parseConfigError',
              'Failed to parse .orca/orchestration.json: {{error}}',
              { error: snapshot.parseError }
            )}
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
