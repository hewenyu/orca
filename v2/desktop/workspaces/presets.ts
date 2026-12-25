import {
  isAbsoluteSparseDirectoryPath,
  normalizeSparseDirectoryLines,
  hasSparseDirectoryParentSegment
} from '../../../src/shared/worktree/creation/sparse-directory-paths'
import { record, records } from '../shell/records'
import type { RuntimeRpcClient } from '../runtime'
import { tr } from '../i18n/language'

export type SparsePreset = { id: string; name: string; directories: string[] }
export function directories(text: string) {
  const paths = normalizeSparseDirectoryLines(text)
  if (
    !paths.length ||
    text.split('\n').some(isAbsoluteSparseDirectoryPath) ||
    paths.some(
      (path) =>
        hasSparseDirectoryParentSegment(path) ||
        path.startsWith('-') ||
        path.includes('\0') ||
        path.split('/').some((v) => v === '.' || !v || v.toLowerCase() === '.git')
    )
  ) {
    throw new Error(tr('Enter paths relative to the repository root.'))
  }
  return paths
}
export async function readPresets(client: RuntimeRpcClient, repoId: string, signal?: AbortSignal) {
  const result = await client.call('repo.sparsePresets', { repo: `id:${repoId}` }, 15000, signal)
  if (!record(result) || !Array.isArray(result.presets)) {
    throw new Error(tr('Could not load sparse checkout presets.'))
  }
  return records(result.presets).flatMap((row) => {
    if (
      typeof row.id !== 'string' ||
      typeof row.name !== 'string' ||
      !Array.isArray(row.directories)
    ) {
      return []
    }
    return [
      {
        id: row.id,
        name: row.name,
        directories: row.directories.filter((d): d is string => typeof d === 'string')
      }
    ]
  })
}
