import { tr } from '../i18n/language'
import type { Desktop } from '../shell/desktop'

import { guardClose } from './guards'
export function requestCloseTab(app: Desktop, tabId: string, leafId?: string) {
  if (app.reviews.applying().has(tabId)) {
    app.toast(tr('Wait for the merge to finish.'))
    return
  }
  const id = app.workspace()
  const file = app.dock.layoutFor(id)?.tabs.find((tab) => tab.id === tabId)
  if (file?.kind === 'agent-session') {
    const { drafts } = app
    const key = file.entityId
    if (drafts.busy(key)) {
      app.toast(tr("Wait for this chat's upload or send to finish."))
      return
    }
    if (drafts.dirty(key)) {
      app.open({
        kind: 'confirm',
        title: tr('Discard unsent changes?'),
        description: tr(
          'Closing this chat discards the current draft, attachments and unsaved queue edits. Messages already held by the host remain in the queue.'
        ),
        action: tr('Discard draft'),
        async run() {
          if (drafts.busy(key)) {
            throw new Error(tr('Wait for the chat to finish sending.'))
          }
          await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user' }, id)
          drafts.discard(key)
        }
      })
      return
    }
  }
  if (file?.kind === 'conflict-review' && app.reviews.dirty(tabId)) {
    app.open({
      kind: 'confirm',
      title: tr('Discard edited merge result?'),
      description: tr(
        'Closing this tab will discard the edited result. The file on disk will stay unchanged.'
      ),
      action: tr('Discard edits'),
      async run() {
        if (app.reviews.applying().has(tabId)) {
          throw new Error(tr('Wait for the merge to finish.'))
        }
        await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user' }, id)
        app.reviews.clear(tabId)
      }
    })
    return
  }
  if (file?.kind === 'diff' && app.reviews.dirty(tabId)) {
    app.open({
      kind: 'confirm',
      title: tr('Discard review comments?'),
      description: tr(
        'Closing this diff will remove the comments from this tab. Copies already added to chat drafts are kept.'
      ),
      action: tr('Discard comments'),
      async run() {
        await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user' }, id)
        app.reviews.clear(tabId)
      }
    })
    return
  }
  if (file?.kind !== 'editor' || !app.documents.dirty().has(file.entityId)) {
    if (file) {
      app.run(
        guardClose(app, id, file, (file.terminal?.panes.length ?? 0) > 1 ? leafId : undefined)
      )
    }
    return
  }
  const buffer = app.documents.find(file.entityId)
  if (buffer?.saving()) {
    app.toast(tr('A save is still in progress.'))
    return
  }
  app.open({
    kind: 'confirm',
    title: tr('Discard unsaved edits?'),
    description: tr('Your changes to {{path}} will be lost.', {
      path: buffer?.source.relativePath ?? file.entityId
    }),
    action: tr('Discard edits'),
    async run() {
      await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user', force: true }, id)
      app.documents.discard(file.entityId)
    }
  })
}
