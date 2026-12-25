import { tr } from '../i18n/language'
import type {
  EditorTabView,
  CommitCompareSnapshot,
  BranchCompareSnapshot
} from '../../../src/shared/editor/views/editor-tab-view-types'
import type { GitBranchChangeEntry } from '../../../src/shared/git/diff/git-diff-compare-types'
import { record } from '../shell/catalog'
import { language } from '../panes/files'
import type { Desktop } from '../shell/desktop'
import type { Change } from './service'

type GitView = Extract<
  EditorTabView,
  { mode: 'git-graph' | 'diff' | 'conflict-review' | 'check-details' }
>
export async function openGitView(
  app: Desktop,
  id: string,
  path: string,
  key: string,
  view: GitView
) {
  const tree = app.catalog.active()
  if (!tree || tree.id !== id) {
    return
  }
  app.floating.set(false)
  const layout = app.dock.layoutFor(id)
  const fileId = `sunshine:${view.mode}:${key}`
  const existing = layout?.tabs.find((t) => t.kind === view.mode && t.entityId === fileId)
  const group = existing
    ? layout?.groups.find((g) => g.tabIds.includes(existing.id))?.id
    : app.dock.group()
  const tabId = existing?.id ?? crypto.randomUUID()
  if (!existing) {
    const file = {
      filePath: `${tree.path.replace(/\/$/, '')}/${path}`,
      relativePath: path,
      language: language(path),
      readOnly: true
    }
    await app.dock.command(
      'openEditorTab',
      { fileId, tabId, groupId: group || undefined, contentType: view.mode, view: { file, view } },
      id
    )
  }
  if (group && app.workspace() === id) {
    app.dock.focus(group, tabId, id)
  }
}

export function graph(app: Desktop) {
  return openGitView(app, app.catalog.activeId(), 'Git Graph', 'history', { mode: 'git-graph' })
}

export function diff(app: Desktop, items: Change[], combined = false) {
  const item = items[0]
  const id = app.catalog.activeId()
  if (!item) {
    return Promise.resolve()
  }
  if (item.conflictStatus === 'unresolved' && !combined) {
    return openGitView(app, id, item.path, item.path, {
      mode: 'conflict-review',
      conflictReview: {
        source: 'live-summary',
        snapshotTimestamp: Date.now(),
        entries: items.flatMap((e) =>
          e.conflictKind ? [{ path: e.path, conflictKind: e.conflictKind }] : []
        )
      }
    })
  }
  const area = item.area === 'staged' ? 'staged' : 'unstaged'
  const keys = items.map((e) => [e.area, e.path])
  return openGitView(
    app,
    id,
    combined ? (area === 'staged' ? 'Staged changes' : 'Unstaged changes') : item.path,
    combined ? JSON.stringify(keys) : `${area}:${item.path}`,
    {
      mode: 'diff',
      diffSource: combined ? 'combined-uncommitted' : area,
      combinedAreaFilter: area,
      branchOldPath: item.oldPath,
      uncommittedEntriesSnapshot: items
    }
  )
}

export async function branchDiff(app: Desktop) {
  const tree = app.catalog.active()
  if (!tree) {
    return
  }
  const upstream = app.source.state()?.upstreamName
  let baseRef = '@{upstream}'
  if (
    !app.settings.checked('sourceControlCompareAgainstUpstream') ||
    !app.source.state()?.upstream
  ) {
    const data = await app.client.call('repo.baseRefDefault', { repo: `id:${tree.repoId}` })
    if (!record(data) || typeof data.defaultBaseRef !== 'string' || !data.defaultBaseRef) {
      throw new Error(tr('Set a default comparison branch in project settings.'))
    }
    baseRef = data.defaultBaseRef
  }
  const result = await app.source.read(tree.id, 'branchCompare', { baseRef })
  if (
    !record(result) ||
    !record(result.summary) ||
    !Array.isArray(result.entries) ||
    !result.entries.every(isEntry)
  ) {
    throw new Error(tr('Branch comparison unavailable.'))
  }
  const s = result.summary
  if (
    s.status !== 'ready' ||
    typeof s.headOid !== 'string' ||
    typeof s.compareRef !== 'string' ||
    typeof s.baseRef !== 'string' ||
    typeof s.mergeBase !== 'string'
  ) {
    throw new Error(
      typeof s.errorMessage === 'string'
        ? s.errorMessage
        : tr('Cannot compare with {{branch}}.', { branch: baseRef })
    )
  }
  const compared = baseRef === '@{upstream}' && upstream ? upstream : s.baseRef
  if (!result.entries.length) {
    app.toast(tr('No files changed since {{branch}}.', { branch: compared }))
    return
  }
  const branchCompare: BranchCompareSnapshot = {
    baseRef: s.baseRef,
    compareRef: s.compareRef,
    headOid: s.headOid,
    mergeBase: s.mergeBase,
    baseOid: typeof s.baseOid === 'string' ? s.baseOid : null,
    compareVersion: `${s.mergeBase}:${s.headOid}`
  }
  await openGitView(
    app,
    tree.id,
    tr('Changes since {{branch}}', { branch: compared }),
    `branch:${baseRef}:${branchCompare.compareVersion}`,
    {
      mode: 'diff',
      diffSource: 'combined-branch',
      branchCompare,
      branchEntriesSnapshot: result.entries
    }
  )
}

function isEntry(item: unknown): item is GitBranchChangeEntry {
  return record(item) && typeof item.path === 'string' && typeof item.status === 'string'
}
export async function commitChanges(
  app: Desktop,
  id: string,
  commitId: string,
  cancel?: AbortSignal
) {
  const result = await app.source.read(id, 'commitCompare', { commitId }, cancel)
  if (
    !record(result) ||
    !record(result.summary) ||
    result.summary.status !== 'ready' ||
    !Array.isArray(result.entries) ||
    !result.entries.every(isEntry)
  ) {
    throw new Error(tr('Commit comparison unavailable.'))
  }
  return { summary: result.summary, entries: result.entries }
}
export async function commitDiff(app: Desktop, commitId: string, subject: string, only?: string) {
  const id = app.catalog.activeId()
  const { summary, entries: files } = await commitChanges(app, id, commitId)
  const entries = files.filter((e) => !only || e.path === only)
  if (!entries.length) {
    throw new Error(tr('No files changed in this commit.'))
  }
  const commitCompare: CommitCompareSnapshot = {
    commitOid: commitId,
    parentOid: typeof summary.parentOid === 'string' ? summary.parentOid : null,
    subject,
    compareRef: String(summary.compareRef),
    baseRef: String(summary.baseRef),
    compareVersion: commitId
  }
  const name = only ?? commitId.slice(0, 7)
  await openGitView(app, id, name, `${commitId}:${only ?? ''}`, {
    mode: 'diff',
    diffSource: only ? 'commit' : 'combined-commit',
    commitCompare,
    commitEntriesSnapshot: entries
  })
}
