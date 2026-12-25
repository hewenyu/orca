/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { cleanup, signal } from 'nsh'
import { z } from 'zod'
import type { RepoHookSettings } from '../../../../src/shared/workspace-setup/orca-yaml-hook-types'
import { resolveHookCommandSourcePolicy } from '../../../../src/shared/workspace-setup/hooks/hook-command-source-policy'
import { Section } from './Section'
import { tr } from '../../i18n/language'
import { Action, Label } from '../../ui/controls'
import { errorText } from '../../shell/catalog'
import { Group, Line, Pick, Segments, Toggle } from '../controls'
import { EditValue } from '../EditValue'
import type { ProjectProps } from './state'
import { Cleanup } from './Cleanup'

function Variables() {
  const expand = signal(false)
  return (
    <>
      <Action
        label={tr('Available environment variables') + (expand() ? '  ⌄' : '  ›')}
        onPress={() => expand.set(!expand())}
      />
      <If when={expand()}>
        <Label size={12} lines={4} ink="muted-foreground">
          $ORCA_ROOT_PATH $ORCA_WORKTREE_PATH $ORCA_WORKSPACE_NAME
        </Label>
      </If>
    </>
  )
}
const issue = z.object({
  localContent: z.string().nullable(),
  sharedContent: z.string().nullable()
})
const shared = z.object({
  hasHooksFile: z.boolean(),
  hooks: z
    .object({ scripts: z.object({ setup: z.string().optional(), archive: z.string().optional() }) })
    .nullish()
})
const empty: RepoHookSettings = { mode: 'auto', scripts: { setup: '', archive: '' } }
function Scripts(props: ProjectProps) {
  const { state: s } = props
  const issueCommand = signal<z.infer<typeof issue>>()
  const config = signal<z.infer<typeof shared>>()
  const error = signal('')
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const advanced = signal(false)
  const hooks = () => s.repo().hookSettings ?? empty
  const saved = () => hooks().scripts
  const source = () =>
    resolveHookCommandSourcePolicy(hooks().commandSourcePolicy, {
      hasLocalScript: Boolean(saved().setup.trim() || saved().archive.trim())
    })
  const update = (patch: Partial<RepoHookSettings>) =>
    s.changeRepo({ hookSettings: { ...hooks(), ...patch } })
  function save(key: 'setup' | 'archive', text: string) {
    return update({ scripts: { ...saved(), [key]: text } })
  }
  async function read() {
    error.set('')
    try {
      const load = (name: string) => s.client.call(name, s.selector, 15000, controller.signal)
      const [command, result] = await Promise.all([
        load('repo.issueCommandRead'),
        load('repo.hooks')
      ])
      if (!controller.signal.aborted) {
        issueCommand.set(issue.parse(command))
        config.set(shared.parse(result))
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        error.set(errorText(e))
      }
    }
  }
  void read()
  async function saveCommand(content: string) {
    await s.write(() => s.client.call('repo.issueCommandWrite', { ...s.selector, content }))
    await read()
  }
  return (
    <>
      <Section
        title="Worktree hooks"
        note="Local scripts stay on this computer. Your team shares orca.yaml."
      >
        <Line first title="Setup script" description="Runs after a new worktree is created." stack>
          <Variables />
          <EditValue
            id="hook-setup"
            placeholder="pnpm install"
            value={saved().setup}
            multiline
            disabled={s.pending()}
            save={(v) => save('setup', v)}
          />
          <Label size={12} ink="muted-foreground">
            {tr('Runs as a single shell script. Saved on this machine.')}
          </Label>
        </Line>
        <Line title="When to run" description="Default behavior when a new worktree is created.">
          <Segments
            id="hook-run"
            value={hooks().setupRunPolicy ?? 'run-by-default'}
            disabled={s.pending()}
            choices={[
              { value: 'ask', label: 'Ask every time' },
              { value: 'run-by-default', label: 'Run by default' },
              { value: 'skip-by-default', label: 'Skip by default' }
            ]}
            change={(v) => {
              if (v === 'ask' || v === 'run-by-default' || v === 'skip-by-default') {
                s.submit(update({ setupRunPolicy: v }))
              }
            }}
          />
        </Line>
        <Toggle
          id="hook-wait"
          title="Wait for setup to complete before starting agent"
          checked={hooks().setupAgentStartupPolicy === 'wait-for-setup'}
          disabled={s.pending()}
          onChange={(v) =>
            s.submit(
              update({ setupAgentStartupPolicy: v ? 'wait-for-setup' : 'start-immediately' })
            )
          }
        />
        <Line
          stack
          title="Archive script"
          description="Runs before a worktree is archived or removed."
        >
          <Variables />
          <EditValue
            id="hook-archive"
            placeholder='echo "$ORCA_WORKSPACE_NAME"'
            value={saved().archive}
            multiline
            disabled={s.pending()}
            save={(v) => save('archive', v)}
          />
          <Label size={12} ink="muted-foreground">
            {tr('Runs as a single shell script. Saved on this machine.')}
          </Label>
        </Line>
        <Line
          stack
          title="Custom GitHub issue command"
          description="Use {{artifact_url}} for the linked issue or PR URL. Leave blank to use the shared default."
        >
          <EditValue
            id="hook-issue"
            value={issueCommand()?.localContent ?? ''}
            placeholder={issueCommand()?.sharedContent ?? ''}
            disabled={s.pending() || !issueCommand()}
            save={saveCommand}
          />
        </Line>
        <If when={error()}>
          <Line title="Could not read shared settings" description={error()}>
            <Action label={tr('Retry')} onPress={() => void read()} />
          </Line>
        </If>
      </Section>
      <Group title="Advanced">
        <Line first title="Command source & orca.yaml">
          <Pick
            id="hook-source"
            value={source()}
            disabled={s.pending()}
            choices={[
              { value: 'shared-only', label: 'orca.yaml only' },
              { value: 'local-only', label: 'Local only' },
              { value: 'run-both', label: 'Run both' }
            ]}
            change={(v) => {
              if (v === 'shared-only' || v === 'local-only' || v === 'run-both') {
                s.submit(update({ commandSourcePolicy: v }))
              }
            }}
          />
        </Line>
        <If when={config()?.hasHooksFile}>
          <Line title="Shared scripts" description="orca.yaml">
            <Action
              testID="hook-view"
              label={tr(advanced() ? 'Hide' : 'Show')}
              onPress={() => advanced.set(!advanced())}
            />
          </Line>
          <If when={advanced()}>
            <Line title="Setup script" stack>
              <Label lines={12}>{config()?.hooks?.scripts.setup || '—'}</Label>
            </Line>
            <Line title="Archive script" stack>
              <Label lines={12}>{config()?.hooks?.scripts.archive || '—'}</Label>
            </Line>
          </If>
        </If>
      </Group>
    </>
  )
}
export function Hooks(props: ProjectProps) {
  return (
    <>
      <If when={props.state.repo().kind === 'git'}>
        <Scripts state={props.state} />
      </If>
      <Cleanup state={props.state} />
    </>
  )
}
