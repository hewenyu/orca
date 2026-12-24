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
    title: folder ? 'New folder' : 'New file',
    initial: parent ? `${parent}/` : '',
    save: (path) => op.add(path, folder)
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
    { label: 'New file…', onSelect: () => newEntry(app, false, parent) },
    { label: 'New folder…', onSelect: () => newEntry(app, true, parent) },
    { type: 'separator' },
    {
      label: 'Undo',
      disabled: !history.can(tree.id, 'undo'),
      onSelect: () => app.run(history.replay(tree.id, 'undo'))
    },
    {
      label: 'Redo',
      disabled: !history.can(tree.id, 'redo'),
      onSelect: () => app.run(history.replay(tree.id, 'redo'))
    }
  ]
  if (item) {
    const full = `${tree.path.replace(/\/$/, '')}/${item.path}`
    const input = (title: string, initial: string, save: (path: string) => Promise<void>) =>
      app.open({ kind: 'title', title, initial, save })
    result.push({ type: 'separator' })
    if (!item.isDirectory) {
      result.push(
        { label: 'Open', onSelect: () => app.run(openFile(app, item.path)) },
        {
          label: 'Duplicate…',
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
        label: 'Rename…',
        onSelect: () =>
          input('Rename or move', item.path, (path) =>
            path === item.path ? Promise.resolve() : operations.rename(item.path, path)
          )
      },
      {
        label: 'Move to…',
        onSelect: () => input('Move to path', '', (path) => operations.rename(item.path, path))
      },
      { label: 'Copy path', onSelect: () => app.run(Clipboard.writeText(full)) },
      { label: 'Copy relative path', onSelect: () => app.run(Clipboard.writeText(item.path)) },
      {
        label: 'Show in file manager',
        onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: full }))
      },
      { type: 'separator' },
      {
        label: 'Move to Trash…',
        onSelect: () =>
          app.open({
            kind: 'confirm',
            title: 'Move to Trash?',
            description: `Move “${item.path}”${item.isDirectory ? ' and its contents' : ''} to the system trash?`,
            action: 'Move to Trash',
            run: () => operations.remove(item.path)
          })
      }
    )
  }
  return result
}
