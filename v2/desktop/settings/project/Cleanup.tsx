/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { computed } from 'nsh'
import {
  readHostWorkspaceCleanupRules,
  getDefaultWorkspaceCleanupRules,
  hasEnabledGeneralWorkspaceCleanupRule,
  type WorkspaceCleanupRules
} from '../../../../src/shared/workspace-cleanup/workspace-cleanup-policy'
import { tr } from '../../i18n/language'
import { Group, Line, Segments } from '../controls'
import { RuleOptions, Protection } from '../Workspaces'
import type { Rule } from '../cleanup'
import type { ProjectProps } from './state'

export function Cleanup(props: ProjectProps) {
  const { state: s } = props
  const global = computed(() =>
    readHostWorkspaceCleanupRules({
      workspaceCleanupPolicy: s.app.settings.value('workspaceCleanupPolicy')
    })
  )
  const defaults = computed(() => {
    const fallback = global()
    return fallback.supported ? fallback.rules : getDefaultWorkspaceCleanupRules()
  })
  const policy = () => s.repo().workspaceCleanupPolicy
  const mode = () => policy()?.mode ?? 'inherit'
  const rules = computed(() => {
    const current = policy()
    return current?.mode === 'custom' ? current.rules : defaults()
  })
  const disabled = () => s.pending() || !global().supported
  function save(next: null | { mode: 'off' } | { mode: 'custom'; rules: WorkspaceCleanupRules }) {
    s.confirm(
      'Save cleanup rules?',
      tr(
        'Automatic cleanup can permanently remove files. These rules will apply on the next scheduled run.'
      ),
      'Save',
      () => s.changeRepo({ workspaceCleanupPolicy: next })
    )
  }
  function update(patch: Partial<WorkspaceCleanupRules>) {
    save({ mode: 'custom', rules: { ...rules(), ...patch } })
  }
  const plan = {
    rules,
    disabled,
    toggle: (key: Rule, enabled: boolean) => update({ [key]: { ...rules()[key], enabled } }),
    days: (key: 'unchanged' | 'inactive', afterDays: number) =>
      update({ [key]: { ...rules()[key], afterDays } }),
    protect: (on: boolean) => update({ keepWhen: on ? 'any-local-files' : 'uncommitted' })
  }
  return (
    <>
      <Group title="Workspace cleanup">
        <Line
          first
          title="Project rules"
          description={
            global().supported
              ? [
                  tr('Global default'),
                  tr(hasEnabledGeneralWorkspaceCleanupRule(defaults()) ? 'On' : 'Off')
                ].join(' · ')
              : 'Update the host to edit these rules.'
          }
        >
          <Segments
            id="project-cleanup"
            disabled={disabled()}
            value={mode()}
            choices={[
              { value: 'off', label: 'Off' },
              { value: 'inherit', label: 'Use global' },
              { value: 'custom', label: 'Custom' }
            ]}
            change={(v) => {
              if (v !== mode()) {
                save(
                  v === 'off'
                    ? { mode: 'off' }
                    : v === 'custom'
                      ? { mode: 'custom', rules: defaults() }
                      : null
                )
              }
            }}
          />
        </Line>
        <If when={mode() === 'custom'}>
          <RuleOptions plan={plan} />
        </If>
      </Group>
      <If when={mode() === 'custom'}>
        <Protection plan={plan} />
      </If>
    </>
  )
}
