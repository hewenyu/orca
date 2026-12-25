/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import type { ShellProps } from '../../shell/desktop'
import { Label } from '../../ui/controls'
import { tr } from '../../i18n/language'
import { EditValue } from '../EditValue'
import { Group, Line, Title, HostToggle, Toggle, Segments, Pick } from '../controls'
import { settings, save, reviewFlags, reviewDefaults } from './control'
import { Recipes } from './Recipes'
import { Budget } from './Budget'

const modes = [
  { value: 'git-username', label: 'Git username' },
  { value: 'custom', label: 'Custom' },
  { value: 'none', label: 'None' }
]
const cadences = [
  { value: 'default', label: 'Automatic' },
  { value: 'reduced', label: 'Less often' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'off', label: 'Manual' }
]
export function GitReview(props: ShellProps) {
  const { app } = props
  const host = app.settings
  const pending = () => host.saving('desktopSourceControl') || !settings(app)
  const group = () => host.text('sourceControlGroupOrder', 'changes-first')
  const current = () => settings(app)?.ai
  return (
    <>
      <Title title="Git & review" />
      <Group title="Git & source control">
        <Line
          first
          title="Branch prefix"
          description="Use your Git username, a custom prefix or no prefix."
        >
          <Segments
            id="git-prefix"
            choices={modes}
            value={host.text('branchPrefix', 'git-username')}
            disabled={host.saving('branchPrefix')}
            change={(v) => host.set('branchPrefix', v)}
          />
        </Line>
        <If when={host.text('branchPrefix') === 'custom'}>
          <Line title="Custom prefix" stack>
            <EditValue
              id="git-custom-prefix"
              value={host.text('branchPrefixCustom')}
              placeholder="feature/"
              save={async (v) => {
                const value = v.trim()
                if (value && /(^[-./]|[\s~^:?*[\\]|\.\.|\/\/|@\{|\.lock\/?$)/u.test(value)) {
                  throw new Error(tr('Invalid branch prefix.'))
                }
                await host.save({ branchPrefixCustom: value })
              }}
            />
          </Line>
        </If>
        <HostToggle
          app={app}
          name="refreshLocalBaseRefOnWorktreeCreate"
          title="Update the local base branch"
          description="When creating a workspace, refresh the remote base and fast-forward its local branch (e.g. main or master) for accurate comparisons."
        />
        <Line
          title="Source control group order"
          description="Choose whether Staged Changes or Changes appear first in Source Control."
        >
          <Pick
            id="git-group"
            choices={[
              { value: 'changes-first', label: 'Changes first' },
              { value: 'staged-first', label: 'Staged first' }
            ]}
            value={group()}
            disabled={pending()}
            change={(v) => {
              if (v === 'changes-first' || v === 'staged-first') {
                app.run(save(app, { sourceControlGroupOrder: v }))
              }
            }}
          />
        </Line>
        <Line
          title="Default comparison base"
          description="Compare commits against the repository default or the branch’s upstream. If there’s no upstream, use the repository default."
        >
          <Pick
            id="git-base"
            choices={[
              { value: 'default', label: 'Repository default' },
              { value: 'upstream', label: 'Branch upstream' }
            ]}
            value={host.checked('sourceControlCompareAgainstUpstream') ? 'upstream' : 'default'}
            disabled={pending()}
            change={(v) =>
              app.run(save(app, { sourceControlCompareAgainstUpstream: v === 'upstream' }))
            }
          />
        </Line>
        <Toggle
          id="git-rename"
          title="Automatically rename branches and worktrees"
          description="When an agent starts, rename the generated branch to match the task. Pushed and manually named branches stay unchanged."
          checked={!!settings(app)?.autoRenameBranchFromWork}
          disabled={pending()}
          onChange={(autoRenameBranchFromWork) => app.run(save(app, { autoRenameBranchFromWork }))}
        />
      </Group>
      <Group title="Source Control AI defaults">
        <Toggle
          first
          id="git-ai"
          title="Show Source Control AI actions"
          description="Show buttons that run the selected agent with each action’s template."
          checked={!!current()?.enabled}
          disabled={pending()}
          onChange={(enabled) => app.run(save(app, { ai: { enabled } }))}
        />
      </Group>
      <If
        when={current()}
        else={
          <Label ink="muted-foreground">{tr('Source control settings are unavailable.')}</Label>
        }
      >
        <If when={current()?.enabled}>
          <Recipes app={app} />
        </If>
        <Group
          title="Hosted-review creation defaults"
          note="Used by repositories that inherit global hosted-review defaults."
        >
          <Each of={reviewFlags} key={(k) => k}>
            {(k, index) => (
              <Toggle
                first={index() === 0}
                id={`review-default-${k()}`}
                title={reviewDefaults[k()][0]}
                description={reviewDefaults[k()][1]}
                checked={!!current()?.prCreationDefaults?.[k()]}
                disabled={pending()}
                onChange={(v) => app.run(save(app, { ai: { prCreationDefaults: { [k()]: v } } }))}
              />
            )}
          </Each>
        </Group>
      </If>
      <Group>
        <Line first title="PR Updates" description="Keeps pull requests and checks up to date.">
          <Pick
            id="pr-refresh"
            choices={cadences}
            value={host.text('prAutoRefresh', 'default')}
            disabled={host.saving('prAutoRefresh')}
            change={(v) => host.set('prAutoRefresh', v)}
          />
        </Line>
      </Group>
      <Budget app={app} host="github" />
      <Budget app={app} host="gitlab" />
    </>
  )
}
