import { tr } from '../i18n/language'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { language, openFile } from '../panes/files'

function checkPath(path: string) {
  if (
    !path ||
    /[\0\r\n\\]/.test(path) ||
    /^[a-z]:/i.test(path) ||
    path
      .split('/')
      .some((part) => !part || part === '..' || part === '.' || part.toLowerCase() === '.git')
  ) {
    throw new Error(tr('Enter a relative path in the workspace.'))
  }
}
function under(path: string, parent: string) {
  return path === parent || path.startsWith(`${parent}/`)
}
export function mutations(app: Desktop) {
  const tree = app.catalog.active()
  if (!tree) {
    throw new Error(tr('Select a workspace first.'))
  }
  const { id } = tree
  const root = tree.path.replace(/\/$/, '')
  const local = { worktree: `id:${id}`, expectedExecutionHostId: 'local' }
  const history = app.fileHistory
  function check(path: string) {
    checkPath(path)
    if (id !== app.catalog.activeId() || root !== app.catalog.active()?.path.replace(/\/$/, '')) {
      throw new Error(tr('The workspace changed. Try again.'))
    }
    const fileId = `${root}/${path}`
    if ([...app.documents.dirty()].some((file) => under(file, fileId))) {
      throw new Error(tr('Save or discard your unsaved edits first.'))
    }
    return fileId
  }
  const refresh = () => app.filesVersion.update((n) => n + 1)
  function stamp(result: unknown) {
    if (!record(result) || typeof result.revision !== 'string') {
      throw new Error(tr('Could not verify the file.'))
    }
    return result.revision
  }
  async function move(from: string, to: string, expected?: string) {
    const oldRoot = check(from)
    const newRoot = check(to)
    const open = app.dock.layoutFor(id)?.editorFiles ?? []
    const renames = open
      .filter((item) => under(item.filePath, oldRoot))
      .map((item) => {
        const relativePath = to + item.relativePath.slice(from.length)
        const filePath = newRoot + item.filePath.slice(oldRoot.length)
        if (open.some((other) => other.filePath === filePath)) {
          throw new Error(tr('A tab already uses this destination.'))
        }
        return {
          fileId: item.filePath,
          newFileId: filePath,
          record: {
            fromFilePath: item.filePath,
            file: {
              filePath,
              relativePath,
              language: language(relativePath),
              readOnly: item.readOnly
            }
          }
        }
      })
    const result = await app.client.call('shell.fileOperation', {
      ...local,
      relativePath: from,
      action: { kind: 'rename', destination: to, expected }
    })
    if (!record(result) || typeof result.identity !== 'string') {
      throw new Error(tr('Could not verify the rename.'))
    }
    if (renames.length) {
      await app.dock.command('renameEditorFiles', { renames }, id).catch(app.fail)
    }
    refresh()
    return result.identity
  }
  function rename(from: string, to: string) {
    return history.start(id, async () => {
      const original = await move(from, to)
      return {
        async undo() {
          await move(to, from, original)
        },
        async redo() {
          await move(from, to, original)
        }
      }
    })
  }
  function reversible(relativePath: string, expected?: string) {
    let snapshot = expected
    let token: string | undefined
    async function trash() {
      const path = check(relativePath)
      const tabs =
        app.dock
          .layoutFor(id)
          ?.tabs.filter((item) => item.kind === 'editor' && under(item.entityId, path)) ?? []
      const result = await app.client.call('shell.fileOperation', {
        ...local,
        relativePath,
        action: { kind: 'move', expected: snapshot }
      })
      if (!record(result) || typeof result.id !== 'string') {
        throw new Error(tr('Could not confirm the move to Trash.'))
      }
      token = result.id
      if (tabs.length) {
        await app.dock
          .command('closeTabs', { tabIds: tabs.map((t) => t.id), recordClose: 'user' }, id)
          .catch(app.fail)
      }
      refresh()
    }
    async function restore() {
      check(relativePath)
      const result = await app.client.call('shell.fileOperation', {
        ...local,
        relativePath,
        action: { kind: 'restore', id: token }
      })
      refresh()
      snapshot = stamp(result)
    }
    return { restore, trash }
  }
  function remove(path: string, expected?: string) {
    return history.start(id, async () => {
      const { trash, restore } = reversible(path, expected)
      await trash()
      return { undo: restore, redo: trash }
    })
  }
  async function add(path: string, folder: boolean, source?: string) {
    await history.start(id, async () => {
      check(path)
      if (source) {
        check(source)
        await app.client.call('files.copy', {
          ...local,
          sourceRelativePath: source,
          destinationRelativePath: path
        })
      } else {
        await app.client.call(folder ? 'files.createDirNoClobber' : 'files.createFile', {
          ...local,
          relativePath: path
        })
      }
      refresh()
      const { trash, restore } = reversible(
        path,
        stamp(
          await app.client.call('shell.fileOperation', {
            ...local,
            relativePath: path,
            action: { kind: 'inspect' }
          })
        )
      )
      return { undo: trash, redo: restore }
    })
    if (!folder && id === app.catalog.activeId()) {
      await openFile(app, path).catch(app.fail)
    }
  }
  return { add, remove, rename }
}
