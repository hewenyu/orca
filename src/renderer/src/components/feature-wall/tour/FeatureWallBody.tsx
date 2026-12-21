import type { JSX } from 'react'
import type { FeatureWallWorkflow } from '../../../../../shared/feature-education/explore/feature-wall-workflows'
import type { FeatureWallOpenSourceTelemetry } from '../../../../../shared/telemetry/schemas/telemetry-property-schemas'
import type { AgentsStep } from '../../../../../shared/feature-education/explore/agents-orchestration-steps'
import type { WorkbenchStep } from '../../../../../shared/feature-education/explore/workbench-steps'
import type { ReviewStep } from '../../../../../shared/feature-education/explore/review-steps'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { cn } from '@/lib/class-names'
import { PreviewMedia, RelatedFeatures } from './FeatureWallPreview'
import { getLocalizedFeatureWallWorkflowCopy } from './feature-wall-tour-localized-copy'
import { TasksAnimatedVisual } from '../task-storyboard/TasksAnimatedVisual'
import { WorkspacesAnimatedVisual } from '../workspace-storyboard/WorkspacesAnimatedVisual'
import { WorkbenchAnimatedVisual } from '../workbench-storyboard/WorkbenchAnimatedVisual'
import { EditorAnimatedVisual } from '../editor-storyboard/EditorAnimatedVisual'
import { AgentsOrchestrationVisual } from '../agents-orchestration/AgentsOrchestrationVisual'
import { ReviewAnimatedVisual } from '../review-storyboard/ReviewAnimatedVisual'
import { GitHubRow, LinearRow } from '../../onboarding/IntegrationsStep'
import { AiCommitPrSettingsCard } from '../commit-pr-settings/AiCommitPrSettingsCard'
import { KeepAwakeCard } from './KeepAwakeCard'
import { useTranslate } from '@/i18n/use-translate'

export function FeatureWallBody(props: {
  selected: FeatureWallWorkflow
  posterUrl: string | null
  gifUrl: string | null
  showGif: boolean
  prefersReducedMotion: boolean
  source: FeatureWallOpenSourceTelemetry
  agentsActiveStep: AgentsStep | null
  workbenchActiveStep: WorkbenchStep | null
  reviewActiveStep: ReviewStep | null
  settings: GlobalSettings | null
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): JSX.Element {
  const t = useTranslate()
  const {
    selected,
    posterUrl,
    gifUrl,
    showGif,
    prefersReducedMotion,
    source,
    agentsActiveStep,
    workbenchActiveStep,
    reviewActiveStep
  } = props
  const isWorkspaces = selected.id === 'workspaces'
  const isTasks = selected.id === 'tasks'
  const isAgents = selected.id === 'agents-orchestration'
  const isWorkbench = selected.id === 'workbench'
  const isReview = selected.id === 'review'
  const isAgentsStatuses = isAgents && agentsActiveStep?.id === 'statuses'
  const isWorkbenchEditor = isWorkbench && workbenchActiveStep?.id === 'editor'
  const isReviewPrView = isReview && reviewActiveStep?.id === 'pr-view'
  const isReviewShip = isReview && reviewActiveStep?.id === 'ship'
  const hasAnimatedVisual = isWorkspaces || isTasks || isAgents || isWorkbench || isReview
  const isOnboardingStatuses = isAgentsStatuses && source === 'onboarding'
  const isReviewSettingStep = isReviewPrView || isReviewShip
  const animatedVisualWidth = isWorkspaces
    ? 'w-[440px]'
    : isWorkbenchEditor
      ? 'w-[600px]'
      : isWorkbench
        ? 'w-[560px]'
        : isReview
          ? 'w-[480px]'
          : isAgentsStatuses
            ? 'w-[420px]'
            : 'w-[520px]'
  const settingWidth = isTasks
    ? 'max-w-[760px]'
    : isAgentsStatuses
      ? isOnboardingStatuses
        ? 'max-w-[360px]'
        : 'max-w-[520px]'
      : isReviewSettingStep
        ? 'max-w-[420px]'
        : 'max-w-[480px]'
  const settingContent = isTasks ? (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <LinearRow compact />
      <GitHubRow compact />
    </div>
  ) : isAgentsStatuses && props.settings ? (
    <KeepAwakeCard settings={props.settings} updateSettings={props.updateSettings} />
  ) : isReviewPrView ? (
    <GitHubRow compact />
  ) : isReviewShip ? (
    <AiCommitPrSettingsCard />
  ) : null
  const shouldUseOnboardingTourZones =
    source === 'onboarding' && hasAnimatedVisual && Boolean(settingContent)
  const shouldStickSetupToBottom = shouldUseOnboardingTourZones
  // Reserve a stable stage so expanding visuals cannot move setup controls.
  const visualStageHeight = isTasks
    ? 'h-[288px]'
    : isWorkbenchEditor
      ? 'h-[390px]'
      : isWorkbench
        ? 'h-[340px]'
        : isReview
          ? 'h-[416px]'
          : isAgentsStatuses
            ? isOnboardingStatuses
              ? 'h-[200px]'
              : 'h-[250px]'
            : 'h-[330px]'
  const animatedVisual = isWorkspaces ? (
    <WorkspacesAnimatedVisual reducedMotion={prefersReducedMotion} />
  ) : isTasks ? (
    <TasksAnimatedVisual reducedMotion={prefersReducedMotion} />
  ) : isReview && reviewActiveStep ? (
    <ReviewAnimatedVisual reducedMotion={prefersReducedMotion} activeStepId={reviewActiveStep.id} />
  ) : isWorkbench ? (
    workbenchActiveStep?.id === 'editor' ? (
      <EditorAnimatedVisual reducedMotion={prefersReducedMotion} />
    ) : (
      <WorkbenchAnimatedVisual reducedMotion={prefersReducedMotion} />
    )
  ) : agentsActiveStep ? (
    <AgentsOrchestrationVisual
      reducedMotion={prefersReducedMotion}
      activeStepId={agentsActiveStep.id}
      widthPx={420}
      heightPx={isOnboardingStatuses ? 200 : 250}
    />
  ) : null
  const animatedVisualNode = (
    <div className={cn('flex w-full items-start justify-center', visualStageHeight)}>
      <div className={cn('max-w-full', animatedVisualWidth)}>{animatedVisual}</div>
    </div>
  )
  const previewVisualNode = shouldUseOnboardingTourZones ? (
    <TourZone className="items-center">{animatedVisualNode}</TourZone>
  ) : (
    animatedVisualNode
  )

  return (
    <div className="flex min-h-full flex-col gap-4 px-8 pb-0 pt-1">
      <div
        className={cn(
          'grid grid-cols-1 items-start gap-7',
          hasAnimatedVisual ? 'justify-items-center' : 'lg:grid-cols-[minmax(0,1fr)_320px]'
        )}
      >
        {!hasAnimatedVisual ? (
          <PreviewMedia
            key={selected.id}
            posterUrl={posterUrl}
            gifUrl={gifUrl}
            showGif={showGif}
            workflowTitle={getLocalizedFeatureWallWorkflowCopy(selected.id).title}
          />
        ) : null}

        {hasAnimatedVisual ? (
          previewVisualNode
        ) : (
          <aside className="flex flex-col gap-5">
            {selected.relatedTileIds.length > 0 ? (
              <RelatedFeatures workflow={selected} source={source} />
            ) : null}
          </aside>
        )}
      </div>
      {settingContent && shouldStickSetupToBottom ? (
        <div className="sticky bottom-0 z-10 -mx-8 mt-auto border-t border-border bg-card/95 px-8 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/85">
          <TourZone
            className={cn(
              'scrollbar-sleek mx-auto max-h-[220px] w-full gap-2 overflow-y-auto',
              settingWidth
            )}
          >
            <>
              <div className="text-center text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
                {t('auto.components.feature.wall.FeatureWallBody.25ec5356d6', 'Setup')}
              </div>
              {settingContent}
            </>
          </TourZone>
        </div>
      ) : settingContent ? (
        <TourZone className={cn('mx-auto w-full', settingWidth)}>{settingContent}</TourZone>
      ) : null}
    </div>
  )
}

function TourZone(props: { className?: string; children: JSX.Element | null }): JSX.Element {
  const { className, children } = props
  return <div className={cn('flex min-w-0 flex-col', className)}>{children}</div>
}
