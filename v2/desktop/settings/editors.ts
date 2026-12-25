import { tr } from '../i18n/language'
import type { BuiltInEditorId } from '../../../src/shared/editor/launch/open-in-applications'
import { record } from '../shell/records'
import type { Desktop } from '../shell/desktop'

const editors = {
  vscode: 'VS Code',
  cursor: 'Cursor',
  zed: 'Zed',
  'devin-desktop': 'Devin Desktop',
  'antigravity-ide': 'Antigravity IDE'
} satisfies Record<BuiltInEditorId, string>

export const externalEditors = Object.entries(editors).map(([value, label]) => ({ value, label }))
export function editorLabel(app: Desktop) {
  return (
    externalEditors.find((row) => row.value === app.prefs.device.choice('externalEditor'))?.label ??
    editors.vscode
  )
}
export async function openExternal(app: Desktop, path: string) {
  const result = await app.client.call('shell.openInExternalEditor', {
    path,
    builtInEditorId: app.prefs.device.choice('externalEditor')
  })
  if (!record(result) || result.ok !== true) {
    throw new Error(
      tr('Could not open {{name}}. Check its installation and command path.', {
        name: editorLabel(app)
      })
    )
  }
}
