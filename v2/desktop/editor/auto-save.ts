import { effect, untracked } from 'nsh'
import type { Desktop } from '../shell/desktop'

export function followAutoSave(app: Desktop) {
  const { documents } = app
  effect(() => {
    if (!app.prefs.device.flag('autoSave') || documents.exiting()) {
      return
    }
    for (const id of documents.dirty()) {
      const doc = documents.find(id)
      if (!doc || doc.source.readOnly) {
        continue
      }
      untracked(() =>
        effect(() => {
          const content = doc.text()
          if (!doc.dirty() || doc.changed() || doc.saving() || doc.failure() || doc.loading()) {
            return
          }
          const timer = setTimeout(() => {
            if (
              doc !== documents.find(id) ||
              doc.text() !== content ||
              doc.changed() ||
              documents.exiting()
            ) {
              return
            }
            app.run(
              doc.save(app).then(() => {
                if (doc.failure()) {
                  app.toast(doc.failure(), true)
                }
              })
            )
          }, 900)
          return () => clearTimeout(timer)
        })
      )
    }
  })
}
