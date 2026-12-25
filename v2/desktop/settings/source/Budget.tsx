/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { signal, cleanup, View, token } from 'nsh'
import { tr } from '../../i18n/language'
import { record } from '../../shell/records'
import type { ShellProps } from '../../shell/desktop'
import { Group, Line } from '../controls'
import { Label, Tool } from '../../ui/controls'

const labels = { core: 'REST API', rest: 'REST API', search: 'Search API', graphql: 'GraphQL API' }
type Bucket = { name: string; remaining: number; limit: number; reset?: number }
export function Budget(props: ShellProps & { host: 'github' | 'gitlab' }) {
  const { app, host } = props
  const github = host === 'github'
  const loading = signal(false)
  const data = signal<Bucket[]>([])
  const controller = new AbortController()
  cleanup(() => controller.abort())
  async function load(force = false) {
    if (loading()) {
      return
    }
    loading.set(true)
    try {
      const response = await app.client.call(
        `${host}.rateLimit`,
        { force },
        18000,
        controller.signal
      )
      if (controller.signal.aborted) {
        return
      }
      const budget = record(response) && response.ok === true ? response.snapshot : undefined
      data.set(
        record(budget)
          ? Object.entries(labels).flatMap(([key, name]) => {
              const bucket = budget[key]
              if (
                !record(bucket) ||
                typeof bucket.remaining !== 'number' ||
                typeof bucket.limit !== 'number' ||
                bucket.limit <= 0
              ) {
                return []
              }
              return [
                {
                  name,
                  remaining: bucket.remaining,
                  limit: bucket.limit,
                  reset: typeof bucket.resetAt === 'number' ? bucket.resetAt : undefined
                }
              ]
            })
          : []
      )
    } catch {
      data.set([])
    } finally {
      loading.set(false)
    }
  }
  void load()
  function status(b: Bucket) {
    const text = tr('{{remaining}} of {{limit}} left', { remaining: b.remaining, limit: b.limit })
    return b.reset
      ? `${text} · ${tr('resets in {{time}}', { time: `${Math.max(0, Math.ceil((b.reset * 1000 - app.clock()) / 60000))}m` })}`
      : text
  }
  return (
    <Group title={github ? 'GitHub API Budget' : 'GitLab API Budget'}>
      <Line
        first
        title={
          github
            ? 'Sunshine uses REST, Search, and GraphQL through the GitHub CLI.'
            : 'Sunshine uses REST through the GitLab CLI.'
        }
        description={
          loading()
            ? 'Loading…'
            : data().length
              ? undefined
              : github
                ? 'GitHub API budget is unavailable.'
                : 'GitLab API budget is unavailable.'
        }
      >
        <Tool
          testID={`budget-${host}`}
          name="RefreshCw"
          label={tr('Refresh')}
          disabled={loading()}
          onPress={() => void load(true)}
        />
      </Line>
      <Each of={data()}>
        {(item) => (
          <View style={{ gap: 7, paddingVertical: 12 }}>
            <View class="flex-row items-center">
              <Label weight={500} grow>
                {tr(item().name)}
              </Label>
              <Label ink="muted-foreground" size={12}>
                {status(item())}
              </Label>
            </View>
            <View style={{ height: 5, borderRadius: 4, backgroundColor: token('muted') }}>
              <View
                style={{
                  height: 5,
                  borderRadius: 4,
                  width: `${Math.max(0, Math.min(100, (item().remaining / item().limit) * 100))}%`,
                  backgroundColor: token(
                    item().remaining / item().limit < 0.1 ? 'destructive' : 'positive'
                  )
                }}
              />
            </View>
          </View>
        )}
      </Each>
    </Group>
  )
}
