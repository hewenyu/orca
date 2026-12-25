/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { computed, Scroll, View, Text, signal, token } from 'nsh'
import type { ShellProps } from '../shell/desktop'
import { Action, Icon, Label, Tool, Geist } from '../ui/controls'
import { Child } from './Child'
import { sourceProjects } from './projects'

export function FolderPanel(props: ShellProps) {
  const { app } = props
  const { catalog } = app
  const refresh = signal(0)
  const plain = () => app.prefs.panel() === 'folders'
  const review = () => app.prefs.panel() === 'checks'
  const projects = computed(() => sourceProjects(catalog.project(), catalog.projects()))
  const count = () => catalog.attached().length
  const emptyText = () =>
    review()
      ? 'PR checks will appear here after worktrees are attached to this folder workspace.'
      : plain()
        ? 'Worktrees created from this workspace will show up here.'
        : 'Changes will appear here after worktrees are attached to this folder workspace.'
  async function reload() {
    await catalog.refresh()
    refresh.update((n) => n + 1)
  }
  return (
    <View class="flex-1 min-h-0 bg-background" testID="folder-view">
      <View
        class="flex-row items-center"
        style={{
          paddingHorizontal: 16,
          minHeight: review() && !count() ? 48 : 64,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <View class="flex-1" style={{ gap: 4 }}>
          <Label weight={500} size={14}>
            {review()
              ? tr('{{name}} checks', { name: catalog.active()?.displayName ?? tr('Folder') })
              : (catalog.active()?.displayName ?? tr('Folder'))}
          </Label>
          <If when={!review() || count() > 0}>
            <Label size={12} ink="muted-foreground">
              {tr(review() ? '{{count}} worktrees' : '{{count}} attached worktrees', {
                count: count()
              })}
            </Label>
          </If>
        </View>
        <If when={!plain()}>
          <Tool
            testID="folder-refresh"
            name="RefreshCw"
            label={tr('Refresh all')}
            onPress={() => app.run(reload())}
          />
        </If>
        <If when={plain() && count() > 0 && projects().length > 0}>
          <Tool
            name="Plus"
            label={tr('Create worktree')}
            testID="attach-another"
            onPress={() =>
              app.open({ kind: 'tree', project: projects()[0], parent: catalog.active() })
            }
          />
        </If>
      </View>
      <Scroll class="flex-1 min-h-0" contentStyle={{ flexGrow: 1 }}>
        <If when={!count()}>
          <View class="flex-1 items-center justify-center" style={{ gap: 8, padding: 16 }}>
            <Label size={14} weight={500}>
              {tr('No attached worktrees yet')}
            </Label>
            <Text
              style={{
                fontSize: 12,
                fontFamily: Geist,
                lineHeight: 20,
                textAlign: 'center',
                maxWidth: 222,
                color: token('muted-foreground')
              }}
            >
              {tr(emptyText())}
            </Text>
            <View style={{ width: '100%', maxWidth: 274, gap: 5, marginTop: 8 }}>
              <Each of={projects()} key={(p) => p.id}>
                {(project) => (
                  <View class="flex-row items-center" style={{ gap: 8 }}>
                    <Icon name="FolderGit2" size={14} />
                    <Label size={12} grow>
                      {project().displayName}
                    </Label>
                    <Action
                      label={tr('Create worktree')}
                      testID={`attach-${project().displayName}`}
                      onPress={() =>
                        app.open({ kind: 'tree', project: project(), parent: catalog.active() })
                      }
                    />
                  </View>
                )}
              </Each>
            </View>
          </View>
        </If>
        <Each of={catalog.attached()} key={({ tree }) => `${tree.id}/${tree.instanceId}`}>
          {(child) => (
            <Child
              app={app}
              plain={plain()}
              review={review()}
              tree={child().tree}
              depth={child().depth}
              refresh={refresh}
            />
          )}
        </Each>
      </Scroll>
    </View>
  )
}
