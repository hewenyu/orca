import { tr } from '../i18n/language'
import { createTwoFilesPatch } from 'diff'
import type { EditorTabView } from '../../../src/shared/editor/views/editor-tab-view-types'
import { record } from '../shell/catalog'
import type { GitService } from './service'

export type DiffSpec = Extract<EditorTabView, { mode: 'diff' }>
type Entry = { path: string; oldPath?: string; staged: boolean }
export type Comparison = {
  path: string
  original: string
  modified: string
  binary: boolean
  image?: string
}
export function paths(spec: DiffSpec, path: string): Entry[] {
  const entries = spec.commitEntriesSnapshot ?? spec.branchEntriesSnapshot
  if (entries?.length) {
    return entries.map((e) => ({
      path: e.path,
      oldPath: e.oldPath,
      staged: false
    }))
  }
  if (spec.uncommittedEntriesSnapshot?.length) {
    return spec.uncommittedEntriesSnapshot.map((e) => ({
      path: e.path,
      oldPath: e.oldPath,
      staged: e.area === 'staged'
    }))
  }
  return [{ path, oldPath: spec.branchOldPath, staged: spec.diffSource === 'staged' }]
}

export async function readDiff(
  git: GitService,
  id: string,
  spec: DiffSpec,
  item: Entry,
  signal: AbortSignal
): Promise<Comparison> {
  const target = { filePath: item.path, oldPath: item.oldPath }
  const commit = spec.commitCompare
  const data = commit
    ? await git.read(
        id,
        'commitDiff',
        { ...target, commitOid: commit.commitOid, parentOid: commit.parentOid },
        signal
      )
    : spec.branchCompare
      ? await git.read(id, 'branchDiff', { ...target, compare: spec.branchCompare }, signal)
      : await git.read(id, 'diff', { ...target, staged: item.staged }, signal)
  if (
    !record(data) ||
    typeof data.originalContent !== 'string' ||
    typeof data.modifiedContent !== 'string'
  ) {
    throw new Error(tr('Unable to compare {{path}}', { path: item.path }))
  }
  if (data.largeDiffRenderLimit || data.tooLarge || data.tooLargeForConnection) {
    throw new Error(
      tr('{{path}} exceeds the comparison size limit. Open the file to inspect it.', {
        path: item.path
      })
    )
  }
  const binary =
    data.kind === 'binary' || data.originalIsBinary === true || data.modifiedIsBinary === true
  return {
    path: item.path,
    original: data.originalContent,
    modified: data.modifiedContent,
    binary,
    image:
      binary &&
      data.isImage &&
      typeof data.mimeType === 'string' &&
      data.mimeType.startsWith('image/')
        ? data.mimeType
        : undefined
  }
}

export async function combined(
  git: GitService,
  id: string,
  spec: DiffSpec,
  items: Entry[],
  signal: AbortSignal
) {
  const patches: string[] = []
  let size = 0
  const skipped: string[] = []
  for (const item of items) {
    signal.throwIfAborted()
    if (size > 3_000_000 || patches.length >= 150) {
      skipped.push(item.path)
      continue
    }
    const old = `a/${item.oldPath ?? item.path}`
    const next = `b/${item.path}`
    if (/[\r\n\t]/.test(old + next)) {
      skipped.push(item.path)
      continue
    }
    try {
      const data = await readDiff(git, id, spec, item, signal)
      const header = `diff --git ${old} ${next}\n`
      if (data.binary) {
        patches.push(`${header}Binary files ${old} and ${next} differ\n`)
        continue
      }
      const patch = createTwoFilesPatch(
        old,
        next,
        data.original,
        data.modified,
        undefined,
        undefined,
        { context: 3, timeout: 180, maxEditLength: 6000 }
      )
      if (!patch || !patch.includes('@@')) {
        skipped.push(item.path)
        continue
      }
      patches.push(header + patch)
      size += patch.length
    } catch {
      signal.throwIfAborted()
      skipped.push(item.path)
    }
  }
  return { patch: patches.join(''), skipped }
}
