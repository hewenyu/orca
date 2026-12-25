import { tr } from '../i18n/language'
import { Clipboard } from 'nsh'
import type { MenuItem } from 'nsh/desktop'
import type { Desktop } from '../shell/desktop'
import { openFile, type Entry } from '../panes/files'
import { mutations } from './mutations'
export type PathItem = Entry & { path: string; depth: number }

export function newEntry(app: Desktop, folder = false, parent = '') {
  if (!app.catalog.active()) {
    return
  }
  const op = mutations(app)
  app.open({
    kind: 'title',
    title: folder ? tr('New folder') : tr('New file'),
    initial: parent ? `${parent}/` : '',
    save: (path) => op.add(path, folder)
  })
}
export function trash(app: Desktop, item: PathItem) {
  const operations = mutations(app)
  app.open({
    kind: 'confirm',
    title: tr('Move to Trash?'),
    description: tr(
      item.isDirectory
        ? 'Move “{{path}}” and its contents to the system trash?'
        : 'Move “{{path}}” to the system trash?',
      { path: item.path }
    ),
    action: tr('Move to Trash'),
    run: () => operations.remove(item.path)
  })
}
export function explorerMenu(app: Desktop, item?: PathItem): MenuItem[] {
  const tree = app.catalog.active()
  if (!tree) {
    return []
  }
  const operations = mutations(app)
  const history = app.fileHistory
  const parent = item?.isDirectory
    ? item.path
    : (item?.path.split('/').slice(0, -1).join('/') ?? '')
  const result: MenuItem[] = [
    { label: tr('New file…'), onSelect: () => newEntry(app, false, parent) },
    { label: tr('New folder…'), onSelect: () => newEntry(app, true, parent) },
    { type: 'separator' },
    {
      label: tr('Undo'),
      disabled: !history.can(tree.id, 'undo'),
      onSelect: () => app.run(history.replay(tree.id, 'undo'))
    },
    {
      label: tr('Redo'),
      disabled: !history.can(tree.id, 'redo'),
      onSelect: () => app.run(history.replay(tree.id, 'redo'))
    }
  ]
  if (item) {
    const full = `${tree.path.replace(/\/$/, '')}/${item.path}`
    const input = (title: string, initial: string, save: (path: string) => Promise<void>) =>
      app.open({ kind: 'title', title: tr(title), initial, save })
    result.push({ type: 'separator' })
    if (!item.isDirectory) {
      result.push(
        { label: tr('Open'), onSelect: () => app.run(openFile(app, item.path)) },
        {
          label: tr('Duplicate…'),
          disabled: item.isSymlink,
          onSelect: () =>
            input('Duplicate file', item.path.replace(/(\.[^./]+)?$/, ' copy$1'), (path) =>
              operations.add(path, false, item.path)
            )
        }
      )
    }
    result.push(
      {
        label: tr('Rename…'),
        onSelect: () =>
          input('Rename or move', item.path, (path) =>
            path === item.path ? Promise.resolve() : operations.rename(item.path, path)
          )
      },
      {
        label: tr('Move to…'),
        onSelect: () => input('Move to path', '', (path) => operations.rename(item.path, path))
      },
      { label: tr('Copy path'), onSelect: () => app.run(Clipboard.writeText(full)) },
      { label: tr('Copy relative path'), onSelect: () => app.run(Clipboard.writeText(item.path)) },
      {
        label: tr('Show in file manager'),
        onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: full }))
      },
      { type: 'separator' },
      {
        label: tr('Move to Trash…'),
        onSelect: () => trash(app, item)
      }
    )
  }
  return result
}
