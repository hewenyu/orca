import { useEffect } from 'react'
import { Bot, Clock, GitPullRequest } from 'lucide-react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { StatCard } from './StatCard'
import { getIntlLocale, translate } from '@/i18n/i18n'
import { formatUiNarrowDuration } from '@/i18n/relative-time-format'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
export { getStatsPaneSearchEntries } from './stats-search'

function formatDuration(ms: number, intlLocale: string): string {
  const narrow = (value: number, unit: 'day' | 'hour' | 'minute'): string =>
    formatUiNarrowDuration(value, unit, intlLocale)
  if (ms <= 0) {
    return narrow(0, 'minute')
  }

  const totalMinutes = Math.floor(ms / 60_000)
  const totalHours = Math.floor(totalMinutes / 60)
  const totalDays = Math.floor(totalHours / 24)
  const remainingHours = totalHours % 24
  const remainingMinutes = totalMinutes % 60

  if (totalDays > 0) {
    return `${narrow(totalDays, 'day')} ${narrow(remainingHours, 'hour')}`
  }
  if (totalHours > 0) {
    return `${narrow(totalHours, 'hour')} ${narrow(remainingMinutes, 'minute')}`
  }
  return narrow(totalMinutes, 'minute')
}

function formatTrackingSince(
  timestamp: number | null,
  t: Translate = translate,
  intlLocale: string = getIntlLocale()
): string {
  if (!timestamp) {
    return ''
  }
  const date = new Date(timestamp)
  return t('auto.components.stats.StatsPane.trackingSince', 'Tracking since {{value0}}', {
    value0: date.toLocaleDateString(intlLocale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  })
}

export function StatsPane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const summary = useAppStoreKey('statsSummary')
  const fetchStatsSummary = appStoreActions.fetchStatsSummary
  useEffect(() => {
    void fetchStatsSummary()
  }, [fetchStatsSummary])

  return (
    <div className="space-y-5">
      {summary ? (
        <div className="space-y-3">
          {summary.totalAgentsSpawned === 0 && summary.totalPRsCreated === 0 ? (
            <div className="flex min-h-[8rem] items-center justify-center rounded-lg border border-dashed border-border/60 bg-card/30 text-sm text-muted-foreground">
              {t(
                'auto.components.stats.StatsPane.73ed07859c',
                'Start your first agent to begin tracking'
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <StatCard
                  label={t('auto.components.stats.StatsPane.9dbec9e675', 'Agents spawned')}
                  value={summary.totalAgentsSpawned.toLocaleString(intlLocale)}
                  icon={<Bot className="size-4" />}
                />
                <StatCard
                  label={t('auto.components.stats.StatsPane.1c96f433e2', 'Time agents worked')}
                  value={formatDuration(summary.totalAgentTimeMs, intlLocale)}
                  icon={<Clock className="size-4" />}
                />
                <StatCard
                  label={t('auto.components.stats.StatsPane.a58aba506f', 'PRs created')}
                  value={summary.totalPRsCreated.toLocaleString(intlLocale)}
                  icon={<GitPullRequest className="size-4" />}
                />
              </div>
              {formatTrackingSince(summary.firstEventAt, t, intlLocale) && (
                <p className="px-1 text-xs text-muted-foreground">
                  {formatTrackingSince(summary.firstEventAt, t, intlLocale)}
                </p>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
