/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { cleanup, computed, signal } from 'nsh'
import { z } from 'zod'
import { Section } from './Section'
import { tr } from '../../i18n/language'
import { errorText } from '../../shell/catalog'
import { record } from '../../shell/records'
import { Tool } from '../../ui/controls'
import { Group, Line, Pick, Segments } from '../controls'
import { EditValue } from '../EditValue'
import { Recipes } from '../source/Recipes'
import { reviewDefaults, reviewFlags, settings } from '../source/control'
import { applyOverrides } from './overrides'
import type { ProjectProps } from './state'

const list = z.object({
  capability: z.string(),
  accounts: z.array(z.object({ host: z.string(), user: z.string(), source: z.string() }))
})
function account(a?: { host: string; user: string }) {
  return a ? `${a.user} @ ${a.host}` : ''
}
function Account(props: ProjectProps) {
  const { state: s } = props
  const inventory = signal<z.infer<typeof list>>()
  const loading = signal(false)
  const error = signal('')
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const current = () => account(s.repo().ghAccount)
  const items = computed(() => {
    const source = inventory()
    const entries =
      source?.accounts.map((a) => ({
        value: account(a),
        label: account(a),
        disabled: source.capability !== 'supported' || a.source !== 'keyring'
      })) ?? []
    if (current() && !entries.some((row) => row.value === current())) {
      entries.push({ value: current(), label: current(), disabled: true })
    }
    return [{ value: '', label: tr('Default (ambient gh login)') }, ...entries]
  })
  async function load(refreshCapability = false) {
    loading.set(true)
    error.set('')
    try {
      const reply = await s.client.call(
        'github.listBindableAccounts',
        { ...s.selector, refreshCapability },
        15000,
        controller.signal
      )
      if (!controller.signal.aborted) {
        inventory.set(list.parse(reply))
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        error.set(errorText(e))
      }
    } finally {
      loading.set(false)
    }
  }
  void load()
  function change(value: string) {
    const candidate = inventory()?.accounts.find((a) => account(a) === value)
    s.submit(
      s.write(async () => {
        if (value) {
          if (!candidate || candidate.source !== 'keyring') {
            throw new Error(tr('Account unavailable'))
          }
          const reply = await s.client.call('github.validateAccountBinding', {
            ...s.selector,
            host: candidate.host,
            user: candidate.user
          })
          if (!record(reply) || reply.ok !== true) {
            throw new Error(
              record(reply) && typeof reply.message === 'string'
                ? reply.message
                : tr('Account unavailable')
            )
          }
        }
        const ghAccount = candidate ? { host: candidate.host, user: candidate.user } : null
        await s.client.call('repo.update', { ...s.selector, updates: { ghAccount } })
      })
    )
  }
  return (
    <Section
      title="GitHub account"
      note="Choose a keyring login for this project. Other projects keep their usual login."
    >
      <Line
        first
        title="Account"
        description={
          error() ||
          (!loading() && inventory()?.capability !== 'supported'
            ? 'Requires GitHub CLI 2.40 or later.'
            : '')
        }
      >
        <Pick
          id="project-gh"
          literal
          choices={items()}
          value={current()}
          disabled={loading() || s.pending() || items().length === 1}
          change={change}
        />
        <Tool
          name="RefreshCw"
          label={tr('Refresh accounts')}
          onPress={() => void load(true)}
          disabled={loading() || s.pending()}
        />
      </Line>
    </Section>
  )
}
function Fork(props: ProjectProps) {
  const { state: s } = props
  const upstream = () => s.repo().upstream
  return (
    <Group title="Fork sync">
      <Line
        first
        title="Upstream repository"
        description="Set the GitHub repository used for fork synchronization."
        stack
      >
        <EditValue
          id="project-upstream"
          placeholder="owner/repo"
          value={upstream() ? `${upstream()?.owner}/${upstream()?.repo}` : ''}
          save={async (value) => {
            if (!value.trim()) {
              return s.changeRepo({ upstream: null })
            }
            const match = /^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/.exec(value.trim())
            if (!match || match.slice(1).some((x) => /^\.+$/.test(x))) {
              throw new Error(tr('Enter owner/repo.'))
            }
            await s.changeRepo({ upstream: { owner: match[1], repo: match[2] } })
          }}
        />
      </Line>
      <Line title="Sync the default branch">
        <Pick
          id="project-fork"
          choices={[
            { value: 'ask', label: 'Ask every time' },
            { value: 'safe-auto', label: 'Fast-forward automatically' },
            { value: 'off', label: 'Off' }
          ]}
          value={s.repo().forkSyncMode ?? 'ask'}
          disabled={s.pending()}
          change={(forkSyncMode) => s.submit(s.changeRepo({ forkSyncMode }))}
        />
      </Line>
      <Line title="Issue source">
        <Segments
          id="project-issue-source"
          choices={[
            { value: 'auto', label: 'Auto' },
            { value: 'origin', label: 'origin' },
            { value: 'upstream', label: 'upstream' }
          ]}
          value={s.repo().issueSourcePreference ?? 'auto'}
          disabled={s.pending()}
          change={(issueSourcePreference) => s.submit(s.changeRepo({ issueSourcePreference }))}
        />
      </Line>
    </Group>
  )
}
const choices = [
  { value: 'global', label: 'Use global' },
  { value: 'yes', label: 'On' },
  { value: 'no', label: 'Off' }
]
function selected(flag?: boolean | null) {
  return flag == null ? 'global' : flag ? 'yes' : 'no'
}
function flag(value: string) {
  return value === 'global' ? undefined : value === 'yes'
}
function hint(on: boolean) {
  return [tr('Global default'), tr(on ? 'On' : 'Off')].join(' · ')
}
export function Source(props: ProjectProps) {
  const { state: s } = props
  const ai = () => s.repo().sourceControlAi
  const global = () => settings(s.app)?.ai
  return (
    <>
      <If when={s.repo().kind === 'git'}>
        <Account state={s} />
        <If when={s.repo().upstream || s.repo().gitRemoteIdentity}>
          <Fork state={s} />
        </If>
      </If>
      <Section
        title="Source control AI"
        note="This project inherits Source Control AI defaults from this device until you override them."
      >
        <Line
          first
          title="Show Source Control AI actions"
          description={hint(global()?.enabled !== false)}
        >
          <Segments
            id="project-ai"
            value={selected(ai()?.enabled)}
            choices={choices}
            disabled={s.pending()}
            change={(v) => s.submit(applyOverrides(s, { enabled: flag(v) }))}
          />
        </Line>
      </Section>
      <Recipes app={s.app} project={s} />
      <Group title="Hosted-review creation defaults">
        <Each of={reviewFlags} key={(f) => f}>
          {(key, index) => (
            <Line
              first={index() === 0}
              title={reviewDefaults[key()][0]}
              description={hint(global()?.prCreationDefaults?.[key()] === true)}
            >
              <Segments
                id={`project-pr-${key()}`}
                value={selected(ai()?.prCreationDefaults?.[key()])}
                choices={choices}
                disabled={s.pending()}
                change={(v) =>
                  s.submit(
                    applyOverrides(s, {
                      prCreationDefaults: { ...ai()?.prCreationDefaults, [key()]: flag(v) }
                    })
                  )
                }
              />
            </Line>
          )}
        </Each>
      </Group>
    </>
  )
}
