/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Clipboard, View, Scroll, cleanup, signal, token, windowSize } from 'nsh'
import type { SkillDiscoveryTarget } from '../../../src/shared/skills/discovery/skills'
import type { ShellProps } from '../shell/desktop'
import { errorText, record } from '../shell/catalog'
import { tr } from '../i18n/language'
import { Frame } from '../ui/dialog'
import { Action, Badge, Label } from '../ui/controls'
import { removal, remove, type Skill, type Removal } from './operations'
import { sourceName } from './Filters'
import { agentLabel } from './Bundled'

export type SkillDetail = {
  skill: Skill
  target: SkillDiscoveryTarget
  refresh: () => void
  deleting?: boolean
}

export function canDelete(skill: Skill) {
  return skill.installed && !['plugin', 'bundled'].includes(skill.sourceKind)
}
export function fileActions(app: ShellProps['app'], skill: Skill) {
  function copy() {
    app.run(Clipboard.writeText(skill.skillFilePath).then(() => app.toast(tr('Copied'))))
  }
  function reveal() {
    app.run(
      app.client.call('shell.openInFileManager', { path: skill.skillFilePath }).then((result) => {
        if (!record(result) || result.ok !== true) {
          throw new Error(tr('Could not reveal file.'))
        }
      })
    )
  }
  return { copy, reveal }
}

function Meta(props: { label: string; value: string; mono?: boolean }) {
  return (
    <View class="flex-row" style={{ gap: 14 }}>
      <View style={{ width: 82 }}>
        <Label size={12.5} ink="muted-foreground" lines={3}>
          {tr(props.label)}
        </Label>
      </View>
      <Label mono={props.mono} grow lines={0} size={12.5}>
        {props.value}
      </Label>
    </View>
  )
}
export function Details(props: ShellProps & { value: SkillDetail }) {
  const { app, value: detail } = props
  const { skill, target } = detail
  const { copy, reveal } = fileActions(app, skill)
  const plan = signal<Removal>()
  const busy = app.busy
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
        if (active) {
          app.surface.set(null)
          detail.refresh()
        }
      }
    } catch (cause) {
      if (!active) {
        app.fail(cause)
      } else {
        plan.set(undefined)
        issue.set(errorText(cause))
      }
    } finally {
      busy.set(false)
    }
  }
  if (detail.deleting && canDelete(skill)) {
    void submit()
  }
  return (
    <Frame app={app} title={skill.name} width={672}>
      <If
        when={plan()}
        else={
          <Scroll style={{ flexShrink: 1, maxHeight: windowSize().height * 0.6 }}>
            <View style={{ gap: 16 }} testID="skill-details">
              <If when={issue()}>
                <Label ink="destructive" lines={0}>
                  {issue()}
                </Label>
              </If>
              <View class="flex-row items-center" style={{ gap: 7, flexWrap: 'wrap' }}>
                <Badge filled label={tr(skill.installed ? 'Installed' : 'Available')} />
                <Badge muted label={sourceName(skill.sourceKind)} />
                <Label size={12} ink="muted-foreground" lines={3}>
                  {[skill.sourceLabel, skill.pluginName].filter(Boolean).join(' · ')}
                </Label>
              </View>
              <Label lines={0} size={14}>
                {skill.description || tr('No description found.')}
              </Label>
              <View
                style={{ borderColor: token('border'), borderTopWidth: 1, paddingTop: 14, gap: 11 }}
              >
                <If when={skill.providers.length}>
                  <Meta label="Agents" value={skill.providers.map(agentLabel).join(', ')} />
                </If>
                <Meta
                  label="Updated"
                  value={
                    skill.updatedAt ? new Date(skill.updatedAt).toLocaleString() : tr('No date')
                  }
                />
                <Meta label="Path" value={skill.skillFilePath} mono />
              </View>
            </View>
          </Scroll>
        }
      >
        {(value) => (
          <>
            <Label ink="destructive" weight={600} lines={3}>
              {tr('This cannot be undone.')}
            </Label>
            <Scroll style={{ flexShrink: 1, maxHeight: windowSize().height * 0.52 }}>
              <View
                style={{ padding: 14, gap: 9, backgroundColor: token('panel'), borderRadius: 9 }}
                testID="skill-deletion"
              >
                <Each of={value().entry.placements}>
                  {(placement) => (
                    <View style={{ gap: 3 }}>
                      <Label weight={600} size={12}>
                        {[placement().rootLabel, placement().kind].join(' · ')}
                      </Label>
                      <Label mono lines={0} size={12}>
                        {placement().path}
                      </Label>
                    </View>
                  )}
                </Each>
                <If when={!value().entry.placements.some((p) => p.kind === 'canonical')}>
                  <Label mono lines={0} size={12}>
                    {tr('The skill itself stays at {{path}}.', {
                      path: value().entry.canonicalPath
                    })}
                  </Label>
                </If>
              </View>
            </Scroll>
          </>
        )}
      </If>
      <View
        class="flex-row items-center"
        style={{
          gap: 8,
          flexWrap: 'wrap',
          borderTopWidth: 1,
          borderColor: token('border'),
          paddingTop: 15
        }}
      >
        <Action variant="ghost" icon="FolderOpen" label={tr('Reveal file')} onPress={reveal} />
        <Action
          variant="ghost"
          icon="Copy"
          label={tr('Copy path')}
          onPress={copy}
          testID="skill-copy"
        />
        <View class="flex-1" />
        <If when={plan()}>
          <Action
            variant="ghost"
            label={tr('Cancel')}
            testID="cancel-skill-delete"
            disabled={busy()}
            onPress={() => plan.set(undefined)}
          />
        </If>
        <If when={canDelete(skill)}>
          <Action
            icon="Trash2"
            label={tr(plan() ? 'Delete' : 'Delete…')}
            testID={plan() ? 'confirm-skill-delete' : 'delete-skill'}
            disabled={busy()}
            danger={!!plan()}
            onPress={() => void submit()}
          />
        </If>
      </View>
    </Frame>
  )
}
