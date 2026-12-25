import { hasGitConflictMarkers } from '../../../src/shared/git/diff/conflict-markers'
import { tr } from '../i18n/language'
import { getDiskBaselineSignature } from '../../../src/shared/file-write/disk-baseline-signature'
import {
  getConflictResolutions,
  type ConflictResolution
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import { mutations } from '../explorer/mutations'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { status, type Status } from './status'
import type { Change } from './service'

export type Choice = 'current' | 'incoming' | 'both'
export type Block = {
  at: number
  end: number
  line: number
  current: string
  incoming: string
  base?: string
  ours: string
  theirs: string
}
export function parseConflicts(text: string) {
  const blocks: Block[] = []
  let open:
    | {
        at: number
        line: number
        size: number
        ours: string
        start: number
        base?: number
        ancestor?: number
        separator?: number
        incoming?: number
      }
    | undefined
  let offset = 0
  let line = 0
  let malformed = false
  while (offset < text.length) {
    const newline = text.indexOf('\n', offset)
    const next = newline === -1 ? text.length : newline + 1
    const at = offset
    const row = text.slice(at, newline === -1 ? text.length : newline).replace(/\r$/, '')
    offset = next
    line++
    const match = /^(<{7,}|[|]{7,}|={7,}|>{7,})(?:[ \t](.*))?$/.exec(row)
    if (!match) {
      continue
    }
    const size = match[1].length
    const kind = match[1][0]
    if (kind === '<') {
      if (open) {
        malformed = true
      }
      open = { at, start: next, line, size, ours: match[2] || 'Current' }
      continue
    }
    if (!open) {
      if (kind === '>' || kind === '|') {
        malformed = true
      }
      continue
    }
    if (size !== open.size) {
      continue
    }
    if (kind === '|' && open.base === undefined && open.separator === undefined) {
      open.base = at
      open.ancestor = next
    } else if (kind === '=' && open.separator === undefined && !match[2]) {
      open.separator = at
      open.incoming = next
    } else if (kind === '>' && open.separator !== undefined && open.incoming !== undefined) {
      blocks.push({
        at: open.at,
        end: next,
        line: open.line,
        ours: open.ours,
        theirs: match[2] || 'Incoming',
        current: text.slice(open.start, open.base ?? open.separator),
        base: open.ancestor === undefined ? undefined : text.slice(open.ancestor, open.separator),
        incoming: text.slice(open.incoming, at)
      })
      open = undefined
    } else {
      malformed = true
    }
  }
  return { blocks, malformed: malformed || !!open }
}
export function resolveText(text: string, choices: Record<number, Choice>, keepUnresolved = false) {
  const { blocks, malformed } = parseConflicts(text)
  if (malformed && !keepUnresolved) {
    throw new Error(tr('Review the incomplete conflict markers in the editor.'))
  }
  const parts: string[] = []
  let start = 0
  for (const block of blocks) {
    const choice = choices[block.at]
    if (!choice && keepUnresolved) {
      continue
    }
    if (!choice) {
      throw new Error(tr('Choose a resolution for each conflict.'))
    }
    parts.push(
      text.slice(start, block.at),
      choice === 'both' ? block.current + block.incoming : block[choice]
    )
    start = block.end
  }
  return parts.join('') + text.slice(start)
}
export async function inspectConflict(
  app: Desktop,
  id: string,
  item: Change,
  signal?: AbortSignal
) {
  if (item.status === 'deleted') {
    return { text: '', binary: false, revision: 'deleted', stamp: undefined }
  }
  // A binary preview may be an empty string. Use the actual file revision for deletion.
  const observed = await app.client.call(
    'shell.fileOperation',
    {
      worktree: `id:${id}`,
      relativePath: item.path,
      expectedExecutionHostId: 'local',
      action: { kind: 'inspect' }
    },
    30000,
    signal
  )
  if (!record(observed) || typeof observed.revision !== 'string') {
    throw new Error(tr('Cannot verify the conflicted file.'))
  }
  const result = await app.client.call(
    'files.readPreview',
    { worktree: `id:${id}`, relativePath: item.path },
    30000,
    signal
  )
  if (
    !record(result) ||
    typeof result.content !== 'string' ||
    result.truncated ||
    result.tooLarge
  ) {
    throw new Error(tr('Unable to read the full file. Review it on disk.'))
  }
  const binary = !!result.isBinary || !!result.isImage
  return {
    text: binary ? '' : result.content,
    stamp: observed.revision,
    binary,
    revision: getDiskBaselineSignature(result.content)
  }
}
type Preview = Awaited<ReturnType<typeof inspectConflict>>
export function applyConflict(
  app: Desktop,
  id: string,
  original: Status,
  item: Change,
  preview: Preview,
  choices: Record<number, Choice>,
  resolution: ConflictResolution,
  edited?: string
) {
  const git = app.source
  const filePath = item.path
  return git.run(
    'Resolve conflict',
    async (call) => {
      const check = async (deleted = false) => {
        const latest = status(await call('status'))
        const entry = latest.entries.find(
          (e) => e.path === filePath && e.conflictStatus === 'unresolved'
        )
        if (
          !entry ||
          latest.head !== original.head ||
          latest.identity !== original.identity ||
          latest.operation !== original.operation ||
          entry.conflictKind !== item.conflictKind ||
          entry.status !== (deleted ? 'deleted' : item.status) ||
          !getConflictResolutions(entry).includes(resolution)
        ) {
          throw new Error(tr('The conflict changed. Refresh and review the current file.'))
        }
        git.ensureSaved([filePath])
      }
      await check()
      const now = await inspectConflict(app, id, item)
      if (
        now.revision !== preview.revision ||
        now.binary !== preview.binary ||
        now.stamp !== preview.stamp
      ) {
        throw new Error(tr('The file changed. Review the updated file before resolving.'))
      }
      if (resolution === 'keep_deletion') {
        // A file re-created after the last read must never be removed by git rm --force.
        if (preview.stamp) {
          if (git.current() !== id) {
            throw new Error(tr('The active workspace changed.'))
          }
          await mutations(app).remove(filePath, preview.stamp)
        }
        await check(true)
        await call('stage', { filePath })
        app.toast(tr('Staged deletion of {{path}}.', { path: filePath }))
        return
      }
      if (!preview.binary) {
        const content = edited ?? resolveText(preview.text, choices)
        if (edited !== undefined && hasGitConflictMarkers(content)) {
          throw new Error(tr('Remove all conflict markers before staging.'))
        }
        if (content !== preview.text) {
          git.ensureSaved([filePath])
          if (id !== git.current()) {
            throw new Error(tr('The active workspace changed.'))
          }
          const result = await app.client.call('files.writeIfUnchanged', {
            worktree: `id:${id}`,
            relativePath: filePath,
            expectedExecutionHostId: 'local',
            content,
            diskPrecondition: { expectedSignature: preview.revision, requireLosslessUtf8: true }
          })
          if (!record(result) || result.ok !== true) {
            throw new Error(
              tr('This file changed or cannot be written safely. Review the file in the editor.')
            )
          }
          await check()
          if ((await inspectConflict(app, id, item)).text !== content) {
            throw new Error(tr('The file changed again. Review it before staging.'))
          }
        }
      }
      git.ensureSaved([filePath])
      await call('resolveConflict', { filePath, resolution })
      app.toast(tr('Resolved {{path}}.', { path: filePath }))
    },
    id
  )
}
