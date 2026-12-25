/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { computed, signal } from 'nsh'
import { z } from 'zod'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Group, Line, Segments } from './controls'
import { EditValue } from './EditValue'

const profile = z.object({
  system: z.string(),
  path: z.string(),
  args: z.array(z.string()).nullable()
})

export function TerminalShell(props: ShellProps) {
  const { app } = props
  const settings = app.settings
  const current = computed(() => profile.safeParse(settings.value('desktopShell')).data)
  const editing = signal(false)
  const disabled = () => settings.saving('desktopShell')
  const path = () => current()?.path ?? ''
  const args = () => current()?.args ?? null
  async function save(next: string, values: string[] | null) {
    await settings.save({ desktopShell: { path: next, args: values } })
    editing.set(false)
  }
  function select(mode: string) {
    if (mode === 'custom') {
      editing.set(!path())
    } else if (path()) {
      app.run(save('', null))
    } else {
      editing.set(false)
    }
  }
  async function changePath(value: string) {
    if (!value.trim()) {
      throw new Error(tr('Choose an executable shell on this computer.'))
    }
    await save(value.trim(), value.trim() === path() ? args() : null)
  }
  return (
    <If when={current()}>
      {(shell) => (
        <Group>
          <Line
            first
            title="Terminal shell"
            description="Choose what Sunshine opens for new local terminal panes."
            stack
          >
            <Segments
              id="terminal-shell"
              literal
              value={editing() || path() ? 'custom' : 'system'}
              choices={[
                {
                  value: 'system',
                  label: tr('System shell ({{shell}})', { shell: shell().system })
                },
                { value: 'custom', label: tr('Custom shell') }
              ]}
              disabled={disabled()}
              change={select}
            />
          </Line>
          <If when={editing() || path()}>
            <Line title="Custom shell executable" stack>
              <EditValue
                id="shell-path"
                value={path()}
                save={changePath}
                placeholder="fish, nu, or /bin/zsh"
                disabled={disabled()}
              />
            </Line>
          </If>
          <If when={path()}>
            <Line title="Shell arguments">
              <Segments
                id="shell-args"
                value={args() === null ? 'default' : 'custom'}
                choices={[
                  { value: 'default', label: 'Default' },
                  { value: 'custom', label: 'Custom' }
                ]}
                disabled={disabled()}
                change={(mode) => app.run(save(path(), mode === 'default' ? null : (args() ?? [])))}
              />
            </Line>
            <If when={args() !== null}>
              <Line title="One argument per line" stack>
                <EditValue
                  id="shell-arguments"
                  multiline
                  value={args()?.join('\n') ?? ''}
                  save={(value) => save(path(), value.split(/\r?\n/u).filter(Boolean))}
                  disabled={disabled()}
                />
              </Line>
            </If>
          </If>
        </Group>
      )}
    </If>
  )
}
