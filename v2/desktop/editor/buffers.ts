import { batch, cleanup, computed, effect, signal } from 'nsh'
import { Application, currentWindow } from 'nsh/desktop'
import { getDiskBaselineSignature } from '../../../src/shared/file-write/disk-baseline-signature'
import {
  filePreviewForPath,
  streamsPreviewByRange
} from '../../../src/shared/file-preview/file-preview-kind'
import type { Desktop } from '../shell/desktop'
import { errorText, record } from '../shell/catalog'

export type Source = { workspace: string; fileId: string; relativePath: string; readOnly?: boolean }
export function createDocuments(unsavedComments: () => string[]) {
  const buffers = new Map<string, ReturnType<typeof createBuffer>>()
  const dirty = signal(new Set<string>())
  const exiting = signal(false)
  const hasEdits = computed(() => dirty().size > 0 || unsavedComments().length > 0)
  const pendingWrites = computed(() => [...dirty()].some((id) => buffers.get(id)?.saving()))
  const window = currentWindow()
  const requestClose = () => {
    if (hasEdits()) {
      exiting.set(true)
    } else {
      Application.quit()
    }
  }
  effect(() => window.set({ closeOnPress: !hasEdits() }))
  cleanup(
    window.on('closePress', () => {
      if (hasEdits()) {
        exiting.set(true)
      }
    })
  )
  cleanup(Application.on('quitRequest', requestClose))
  function mark(fileId: string, changed: boolean) {
    if (changed === dirty().has(fileId)) {
      return
    }
    const paths = new Set(dirty())
    if (changed) {
      paths.add(fileId)
    } else {
      paths.delete(fileId)
    }
    dirty.set(paths)
  }
  function acquire(source: Source) {
    let buffer = buffers.get(source.fileId)
    if (!buffer) {
      buffer = createBuffer(source, mark)
      buffers.set(source.fileId, buffer)
    }
    return buffer
  }
  function release(fileId: string) {
    if (!dirty().has(fileId) && !buffers.get(fileId)?.saving()) {
      buffers.delete(fileId)
    }
  }
  function discard(fileId: string) {
    buffers.delete(fileId)
    mark(fileId, false)
  }
  return {
    acquire,
    release,
    dirty,
    discard,
    exiting,
    unsavedComments,
    pendingWrites,
    find: (fileId: string) => buffers.get(fileId)
  }
}
export type Documents = ReturnType<typeof createDocuments>
export type BufferModel = ReturnType<typeof createBuffer>

type Format = 'text' | 'binary' | 'image' | 'video' | 'audio'
function createBuffer(source: Source, mark: (id: string, dirty: boolean) => void) {
  const { fileId, workspace, relativePath } = source
  const target = { worktree: `id:${workspace}`, relativePath }
  const format = signal<Format>('text')
  const image = signal('')
  const size = signal<number>()
  const text = signal('')
  const base = signal('')
  const loading = signal(true)
  const failure = signal('')
  const changed = signal(false)
  const saving = signal(false)
  const dirty = () => text() !== base()
  let generation = 0
  const ready = signal(false)
  let refreshAfterSave = false
  let pending: AbortController | undefined
  function abort() {
    generation++
    pending?.abort()
    pending = undefined
  }
  function edit(value: string) {
    if (source.readOnly || !ready() || format() !== 'text') {
      return
    }
    text.set(value)
    mark(fileId, dirty() || saving())
  }
  function replace(value: string) {
    batch(() => {
      text.set(value)
      base.set(value)
      changed.set(false)
      mark(fileId, false)
    })
  }
  async function read(app: Desktop, discard = false) {
    if (saving()) {
      refreshAfterSave = true
      return
    }
    abort()
    const ticket = generation
    pending = new AbortController()
    const signal = pending.signal
    const preview = filePreviewForPath(relativePath)
    try {
      const info = await app.client.call('files.stat', target, 30000, signal)
      if (ticket !== generation) {
        return
      }
      if (record(info) && typeof info.size === 'number') {
        size.set(info.size)
      }
      const media = streamsPreviewByRange(preview)
      const data = media
        ? undefined
        : await app.client.call('files.readPreview', target, 30000, signal)
      if (ticket !== generation) {
        return
      }
      if (!media && (!record(data) || typeof data.content !== 'string')) {
        throw new Error('Could not read this file.')
      }
      failure.set('')
      if (!discard && dirty()) {
        changed.set(!record(data) || data.isBinary === true || data.content !== base())
        return
      }
      const content = record(data) && typeof data.content === 'string' ? data.content : ''
      if (media) {
        format.set(preview?.kind ?? 'binary')
      } else if (
        record(data) &&
        data.isImage &&
        typeof data.mimeType === 'string' &&
        data.mimeType.startsWith('image/')
      ) {
        format.set('image')
        image.set(`data:${data.mimeType};base64,${content}`)
      } else {
        format.set(record(data) && data.isBinary ? 'binary' : 'text')
      }
      ready.set(true)
      replace(format() === 'text' ? content : '')
    } catch (error) {
      if (ticket === generation) {
        failure.set(errorText(error))
        if (ready()) {
          changed.set(true)
        }
      }
    } finally {
      if (ticket === generation) {
        pending = undefined
        loading.set(false)
      }
    }
  }
  async function save(app: Desktop) {
    if (!dirty() || saving() || source.readOnly || format() !== 'text') {
      return
    }
    abort()
    saving.set(true)
    failure.set('')
    const content = text()
    const signature = getDiskBaselineSignature(base())
    try {
      const reply = await app.client.call('files.writeIfUnchanged', {
        ...target,
        expectedExecutionHostId: 'local',
        content,
        diskPrecondition: { expectedSignature: signature, requireLosslessUtf8: true }
      })
      if (!record(reply) || reply.ok !== true) {
        changed.set(true)
        throw new Error(
          record(reply) && reply.diskConflict === 'not-utf8'
            ? 'This file cannot be saved without changing its encoding.'
            : 'The file changed on disk. Review the changes before saving.'
        )
      }
      base.set(content)
      mark(fileId, dirty() || saving())
      changed.set(false)
      app.filesVersion.update((v) => v + 1)
    } catch (error) {
      failure.set(errorText(error))
    } finally {
      saving.set(false)
      mark(fileId, dirty())
      if (refreshAfterSave) {
        refreshAfterSave = false
        void read(app)
      }
    }
  }
  function keep(disk: string) {
    base.set(disk)
    changed.set(false)
    failure.set('')
    mark(fileId, dirty() || saving())
  }
  return {
    source,
    format,
    text,
    base,
    dirty,
    image,
    size,
    loading,
    failure,
    changed,
    saving,
    edit,
    save,
    read,
    abort,
    keep,
    ready
  }
}

export function requestCloseTab(app: Desktop, tabId: string) {
  const id = app.workspace()
  const file = app.dock.layoutFor(id)?.tabs.find((tab) => tab.id === tabId)
  if (file?.kind === 'diff' && app.reviews.list(tabId).some((row) => row.text.trim())) {
    app.open({
      kind: 'confirm',
      title: 'Discard review comments?',
      description:
        'Closing this diff will remove the comments from this tab. Copies already added to chat drafts are kept.',
      action: 'Discard comments',
      async run() {
        await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user' }, id)
        app.reviews.clear(tabId)
      }
    })
    return
  }
  if (file?.kind !== 'editor' || !app.documents.dirty().has(file.entityId)) {
    app.run(app.dock.closeTab(tabId))
    return
  }
  const buffer = app.documents.find(file.entityId)
  if (buffer?.saving()) {
    app.toast('A save is still in progress.')
    return
  }
  app.open({
    kind: 'confirm',
    title: 'Discard unsaved edits?',
    description: `Your changes to ${buffer?.source.relativePath ?? file.entityId} will be lost.`,
    action: 'Discard edits',
    async run() {
      await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user', force: true }, id)
      app.documents.discard(file.entityId)
    }
  })
}
