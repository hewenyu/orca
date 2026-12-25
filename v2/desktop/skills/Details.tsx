/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Clipboard, View, cleanup, signal, token } from 'nsh'
import type { SkillDiscoveryTarget } from '../../../src/shared/skills/discovery/skills'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { tr } from '../i18n/language'
import { Action, Label, Tool } from '../ui/controls'
import { removal, remove, type Skill, type Removal } from './operations'
import { agentLabel } from './Bundled'

type Props = ShellProps & { skill: Skill; target: SkillDiscoveryTarget; refresh: () => void }
export function Details(props: Props) {
  const { app, skill, target } = props
  const plan = signal<Removal>()
  const busy = signal(false)
  const issue = signal('')
  let active = true
  cleanup(() => {
    active = false
  })
  async function submit() {
    if (busy() || !active) {
      return
    }
    busy.set(true)
    issue.set('')
    const approved = plan()
    try {
      if (!approved) {
        const result = await removal(app, target, skill)
        if (active) {
          plan.set(result)
        }
      } else {
        await remove(app, approved, () => active)
        app.toast(tr('Deleted'))
        props.refresh()
      }
    } catch (cause) {
      if (!active) {
        app.fail(cause)
      } else {
        plan.set(undefined)
        issue.set(errorText(cause))
      }
    } finally {
      if (active) {
        busy.set(false)
      }
    }
  }
  function copy() {
    app.run(Clipboard.writeText(skill.skillFilePath).then(() => app.toast(tr('Copied'))))
  }
  return (
    <View style={{ gap: 10, paddingHorizontal: 18, paddingBottom: 18 }} testID="skill-details">
      <Label lines={150} size={13}>
        {skill.description || tr('No description found.')}
      </Label>
      <View class="flex-row items-center" style={{ gap: 8 }}>
        <Label grow lines={250} ink="muted-foreground" size={12}>
          {skill.skillFilePath}
        </Label>
        <Tool name="Copy" label={tr('Copy path')} onPress={copy} testID="skill-copy" />
      </View>
      <Label size={12} ink="muted-foreground" lines={12}>
        {[
          skill.sourceLabel,
          skill.pluginName,
          skill.providers.map(agentLabel).join(', '),
          skill.updatedAt && new Date(skill.updatedAt).toLocaleString()
        ]
          .filter(Boolean)
          .join(' · ')}
      </Label>
      <If when={plan()}>
        {(value) => (
          <View
            style={{ padding: 14, gap: 9, backgroundColor: token('panel'), borderRadius: 9 }}
            testID="skill-deletion"
          >
            <Label ink="destructive" weight={600}>
              {tr('This cannot be undone.')}
            </Label>
            <Each of={value().entry.placements}>
              {(placement) => (
                <View style={{ gap: 3 }}>
                  <Label weight={600} size={12}>
                    {[placement().rootLabel, placement().kind].join(' · ')}
                  </Label>
                  <Label lines={300} size={12}>
                    {placement().path}
                  </Label>
                </View>
              )}
            </Each>
            <If when={!value().entry.placements.some((p) => p.kind === 'canonical')}>
              <Label lines={300} size={12}>
                {tr('The skill itself stays at {{path}}.', { path: value().entry.canonicalPath })}
              </Label>
            </If>
          </View>
        )}
      </If>
      <If when={issue()}>
        <Label ink="destructive" lines={300}>
          {issue()}
        </Label>
      </If>
      <View class="flex-row items-center" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <If when={plan()}>
          <Action
            label={tr('Cancel')}
            testID="cancel-skill-delete"
            disabled={busy()}
            onPress={() => plan.set(undefined)}
          />
        </If>
        <Action
          label={tr(plan() ? 'Delete' : 'Delete…')}
          testID={plan() ? 'confirm-skill-delete' : 'delete-skill'}
          disabled={busy()}
          danger={!!plan()}
          onPress={() => void submit()}
        />
      </View>
    </View>
  )
}
