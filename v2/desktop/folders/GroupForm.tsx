/* oxlint-disable react/jsx-no-undef -- NSH compiles Each and If. */
import { tr } from '../i18n/language'
import { cleanup, Scroll, View, signal } from 'nsh'
import { folderWorkspaceKey } from '../../../src/shared/workspace/identity/workspace-scope'
import { errorText, record, records } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { Label, Row } from '../ui/controls'
import { Field, Frame, Footer, operation } from '../ui/dialog'

type Repository = { path: string; displayName: string }

export function GroupForm(props: ShellProps & { path: string }) {
  const { app, path } = props
  const op = operation(app)
  const name = signal(path.split('/').pop() ?? '')
  const title = signal(tr('My Workspace'))
  const selected = signal<string[]>([])
  const repos = signal<Repository[]>([])
  const pending = signal(true)
  const hint = signal('')
  const controller = new AbortController()
  const existing = () => app.catalog.projects().find((item) => item.groupId && item.path === path)
  let groupId = existing()?.groupId
  cleanup(() => controller.abort())
  async function scan() {
    try {
      if (groupId) {
        hint.set('Using the existing group at this location.')
        return
      }
      const reply = await app.client.call(
        'projectGroup.scanNested',
        { path },
        30000,
        controller.signal
      )
      if (!record(reply) || reply.selectedPath !== path || !Array.isArray(reply.repos)) {
        throw new Error(tr('Could not check nested repositories.'))
      }
      const items = records(reply.repos).flatMap((item) =>
        typeof item.path === 'string' && typeof item.displayName === 'string'
          ? [{ path: item.path, displayName: item.displayName }]
          : []
      )
      repos.set(items)
      if (reply.timedOut || reply.truncated || reply.stopped) {
        hint.set('Scan incomplete. You can add more projects later.')
      } else if (!items.length) {
        hint.set('No nested repositories found. You can use other projects in this workspace.')
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        op.error.set(errorText(error))
      }
    } finally {
      pending.set(false)
    }
  }
  void scan()
  function toggle(target: string) {
    selected.update((items) =>
      items.includes(target) ? items.filter((id) => id !== target) : [...items, target]
    )
  }
  function submit() {
    if (pending() || !title().trim() || !name().trim()) {
      return
    }
    op.run(async () => {
      groupId ??= existing()?.groupId
      if (!groupId) {
        const reply = selected().length
          ? await app.client.call(
              'projectGroup.importNested',
              {
                mode: 'group',
                parentPath: path,
                groupName: name().trim(),
                projectPaths: selected()
              },
              90000
            )
          : await app.client.call('projectGroup.create', {
              name: name().trim(),
              parentPath: path,
              createdFrom: 'manual'
            })
        if (!record(reply) || !record(reply.group) || typeof reply.group.id !== 'string') {
          throw new Error(tr('The group could not be created.'))
        }
        groupId = reply.group.id
        if (typeof reply.failedCount === 'number' && reply.failedCount > 0) {
          app.toast(tr('{{count}} repositories could not be added.', { count: reply.failedCount }))
        }
      }
      const saved = await app.client.call(
        'folderWorkspace.create',
        { projectGroupId: groupId, folderPath: path, name: title().trim(), runHooks: false },
        60000
      )
      if (
        !record(saved) ||
        !record(saved.folderWorkspace) ||
        typeof saved.folderWorkspace.id !== 'string'
      ) {
        throw new Error(tr('The folder workspace was not returned.'))
      }
      if (typeof saved.warning === 'string' && saved.warning) {
        app.toast(saved.warning)
      }
      const id = folderWorkspaceKey(saved.folderWorkspace.id)
      await app.catalog.refresh((w) => w.id === id)
      app.select(id)
      switchPanel(app, 'folders')
    })
  }
  return (
    <Frame app={app} title={tr('Folder workspace')} error={op.error()}>
      <Label ink="muted-foreground" lines={2}>
        {path}
      </Label>
      <If when={!existing()}>
        <Field label={tr('Group name')} value={name} testID="group-name" submit={submit} />
      </If>
      <Field
        label={tr('Workspace name')}
        value={title}
        testID="group-workspace-name"
        submit={submit}
      />
      <If when={pending() || !!hint()}>
        <Label ink="muted-foreground" size={12} lines={3}>
          {pending() ? tr('Looking for Git repositories…') : tr(hint())}
        </Label>
      </If>
      <If when={repos().length}>
        <Label weight={500}>{tr('Add nested projects')}</Label>
        <Scroll style={{ maxHeight: 202 }}>
          <View>
            <Each of={repos()} key={(item) => item.path}>
              {(item) => (
                <Row
                  testID={`nested-${item().displayName}`}
                  label={item().path.slice(path.length).replace(/^\//, '')}
                  icon={selected().includes(item().path) ? 'SquareCheck' : 'Square'}
                  onPress={() => toggle(item().path)}
                />
              )}
            </Each>
          </View>
        </Scroll>
      </If>
      <Footer
        app={app}
        submit={submit}
        label={tr('Create workspace')}
        disabled={pending() || !name().trim() || !title().trim()}
      />
    </Frame>
  )
}
