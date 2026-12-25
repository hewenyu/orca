import type { Desktop } from '../shell/desktop'
import { record, records } from '../shell/catalog'
export type Entry = { name: string; isDirectory: boolean; isSymlink: boolean }
export function entries(result: unknown): Entry[] {
  const values = Array.isArray(result) ? result : record(result) ? result.entries : undefined
  return records(values).flatMap((item) =>
    typeof item.name === 'string'
      ? [
          {
            name: item.name,
            isDirectory: item.isDirectory === true,
            isSymlink: item.isSymlink === true
          }
        ]
      : []
  )
}
export function language(path: string) {
  const types: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescriptreact',
    js: 'javascript',
    jsx: 'javascriptreact',
    json: 'json',
    py: 'python',
    rs: 'rust',
    go: 'go',
    sh: 'shellscript',
    md: 'markdown',
    css: 'css',
    html: 'html',
    yaml: 'yaml',
    yml: 'yaml',
    java: 'java',
    c: 'c',
    cpp: 'cpp'
  }
  return types[path.split('.').at(-1)?.toLowerCase() ?? ''] ?? 'plaintext'
}
export async function openFile(
  app: Desktop,
  relativePath: string,
  line?: number,
  column?: number,
  preview = false,
  navigating = false
) {
  const tree = app.catalog.active()
  if (!tree) {
    return
  }
  app.floating.set(false)
  const filePath = `${tree.path.replace(/\/$/, '')}/${relativePath}`
  const live = app.dock.layout()
  const existing = live?.tabs.find((tab) => tab.kind === 'editor' && tab.entityId === filePath)
  const groupId = existing
    ? live?.groups.find((group) => group.tabIds.includes(existing.id))?.id
    : app.dock.group()
  const tabId = existing?.id ?? crypto.randomUUID()
  if (!existing) {
    const dirtyTabIds = (live?.tabs ?? [])
      .filter((t) => t.kind === 'editor' && app.documents.dirty().has(t.entityId))
      .map((t) => t.id)
    const asPreview = preview && app.prefs.device.flag('previewTabs') && dirtyTabIds.length <= 256
    await app.dock.command(
      'openEditorTab',
      {
        tabId,
        groupId: groupId || undefined,
        fileId: filePath,
        ...(asPreview ? { preview: true, dirtyTabIds } : {}),
        contentType: 'editor',
        file: { filePath, relativePath, language: language(relativePath) }
      },
      tree.id
    )
  }
  if (existing?.isPreview && !preview) {
    await app.dock.command('promotePreviewTab', { tabId }, tree.id)
  }
  if (tree.id !== app.workspace()) {
    return
  }
  if (!navigating) {
    app.locations.visit(tree.id, { path: relativePath, line, column })
  }
  app.file.set(relativePath)
  app.line.set(line)
  app.goTo.set(line ? { path: filePath, line, column: column ?? 1 } : undefined)
  if (groupId) {
    app.dock.focus(groupId, tabId, tree.id)
  }
  app.surface.set(null)
  if (existing) {
    app.documents.find(filePath)?.focus()
  }
}
