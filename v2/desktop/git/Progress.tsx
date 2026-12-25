/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { View, computed } from 'nsh'
import { surfaceScheme } from '../ui/surfaces'
import { Menu } from 'nsh/desktop'
import { actionMenu, enabled } from '../settings/source/control'
import { Action, Label, Icon, Tool } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import { operation } from './actions'
import { diff } from './tabs'

export function Progress(props: ShellProps) {
  const { app } = props
  const git = app.source
  const unresolved = computed(() => git.changes().filter((e) => e.conflictStatus === 'unresolved'))
  const kind = computed(() => git.state()?.operation ?? 'unknown')
  const title = computed(
    () =>
      ({
        merge: 'Merging',
        rebase: 'Rebasing',
        'cherry-pick': 'Cherry-picking',
        revert: 'Reverting'
      })[kind()] ?? 'Conflicts'
  )
  function menu() {
    app.run(
      Menu.popup([
        ...unresolved().map((item) => ({
          label: item.path,
          onSelect: () => app.run(diff(app, [item]))
        })),
        { type: 'separator' },
        ...(enabled(app)
          ? [
              {
                label: tr('Resolve conflicts with AI…'),
                disabled: !unresolved().length,
                onSelect: () => {
                  const prompt = `Review the conflicts during ${kind()} in the following files and propose a resolution.\n${unresolved()
                    .map((e) => e.path)
                    .join('\n')}`
                  app.run(Menu.popup(actionMenu(app, 'resolveConflicts', prompt)))
                }
              }
            ]
          : []),
        {
          label: tr('Abort {{operation}}…', { operation: kind() }),
          disabled: !git.ready(),
          onSelect: () => operation(app, true)
        }
      ])
    )
  }
  return (
    <View
      class="flex-row items-center"
      style={{
        margin: 6,
        borderRadius: 8,
        paddingHorizontal: 7,
        gap: 6,
        minHeight: 42,
        backgroundColor: surfaceScheme() === 'dark' ? '#fbbf241e' : '#f4ebd9'
      }}
    >
      <View class="flex-1">
        <View class="flex-row items-center gap-1">
          <Icon name="TriangleAlert" ink="notice" size={13} />
          <Label ink="notice" weight={500} size={12}>
            {tr(title())}
          </Label>
        </View>
        <Label ink="muted-foreground" size={11}>
          {git.state()?.branch || git.state()?.head.slice(0, 8)}
        </Label>
      </View>
      <If
        when={unresolved().length}
        else={
          <Action
            primary
            label={tr('Continue')}
            testID="git-continue"
            onPress={() => operation(app, false)}
            disabled={!git.ready()}
          />
        }
      >
        <Action
          primary
          label={tr('Resolve')}
          testID="git-resolve"
          onPress={() => app.run(diff(app, unresolved()))}
          disabled={!git.ready()}
        />
      </If>
      <Tool
        name="Ellipsis"
        label={tr('More actions')}
        testID="operation-menu"
        onPress={menu}
        side={20}
      />
    </View>
  )
}
