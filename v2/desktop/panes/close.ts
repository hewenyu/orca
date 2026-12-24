import type { Desktop } from '../shell/desktop'

export function requestCloseTab(app: Desktop, tabId: string) {
  const id = app.workspace()
  const file = app.dock.layoutFor(id)?.tabs.find((tab) => tab.id === tabId)
  if (file?.kind === 'agent-session') {
    const { drafts } = app
    const key = file.entityId
    if (drafts.busy(key)) {
      app.toast("Wait for this chat's upload or send to finish.")
      return
    }
    if (drafts.dirty(key)) {
      app.open({
        kind: 'confirm',
        title: 'Discard unsent changes?',
        description:
          'Closing this chat discards the current draft, attachments and unsaved queue edits. Messages already held by the host remain in the queue.',
        action: 'Discard draft',
        async run() {
          if (drafts.busy(key)) {
            throw new Error('Wait for the chat to finish sending.')
          }
          await app.dock.command('closeTabs', { tabIds: [tabId], recordClose: 'user' }, id)
          drafts.discard(key)
        }
      })
      return
    }
  }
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
