/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, computed } from 'nsh'
import type { ShellProps } from '../shell/desktop'
import { Label } from '../ui/controls'
import { Document } from '../editor/Document'
import type { Tab } from './layout'

export function FilePreview(props: ShellProps & { tab: Tab; group: string }) {
  const { app } = props
  const files = computed(() => {
    const file = app.dock.layout()?.editorFiles.find((item) => item.filePath === props.tab.entityId)
    if (!file || props.tab.kind !== 'editor') {
      return []
    }
    return [
      {
        workspace: app.workspace(),
        fileId: file.filePath,
        relativePath: file.relativePath,
        readOnly: file.readOnly,
        tabId: props.tab.id
      }
    ]
  })
  return (
    <View class="flex-1 min-h-0">
      <Each of={files()} key={(file) => JSON.stringify([file.tabId, file.fileId])}>
        {(file) => <Document app={app} group={props.group} tabId={file().tabId} source={file()} />}
      </Each>
      <If when={!files().length}>
        <View class="flex-1 items-center justify-center">
          <Label ink="muted-foreground">{props.tab.entityId}</Label>
        </View>
      </If>
    </View>
  )
}
