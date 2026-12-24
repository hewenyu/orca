/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, computed } from 'nsh'
import type { ShellProps } from '../shell/desktop'
import { Label } from '../ui/controls'
import { NativeChat } from '../chat/NativeChat'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import { CheckDetails } from '../review/CheckDetails'
import { Conflict } from '../git/Conflict'
import { Graph } from '../git/Graph'
import { Difference } from '../git/Difference'
import { Document } from '../editor/Document'
import type { Tab } from './layout'

export function FilePreview(props: ShellProps & { tab: Tab; group: string }) {
  const { app } = props
  const chats = computed(() => {
    const tab = props.tab
    return tab.kind === 'agent-session' && isSupportedPersonalTuiAgent(tab.agentSessionAgent)
      ? [{ id: tab.entityId, agent: tab.agentSessionAgent }]
      : []
  })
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
  const diffs = computed(() => {
    const tab = props.tab
    const data = tab.editorView
    return data?.view.mode === 'diff'
      ? [{ id: tab.id, path: data.file.relativePath, spec: data.view }]
      : []
  })
  const checks = computed(() => {
    const { editorView, id } = props.tab
    const data = editorView?.view
    return data?.mode === 'check-details' && data.checkRunDetails
      ? [{ id, state: data.checkRunDetails }]
      : []
  })
  const conflicts = computed(() =>
    props.tab.editorView?.view.mode === 'conflict-review'
      ? [{ tabId: props.tab.id, path: props.tab.editorView.file.relativePath }]
      : []
  )
  return (
    <View class="flex-1 min-h-0">
      <Each of={chats()} key={(item) => `${item.id}/${item.agent}`}>
        {(item) => (
          <NativeChat app={app} sessionId={item().id} agent={item().agent} group={props.group} />
        )}
      </Each>
      <Each of={checks()} key={(item) => item.id}>
        {(item) => <CheckDetails app={app} state={item().state} />}
      </Each>
      <Each of={conflicts()} key={(tab) => tab.tabId}>
        {(data) => (
          <Conflict app={app} group={props.group} tabId={data().tabId} path={data().path} />
        )}
      </Each>
      <Each of={files()} key={(file) => JSON.stringify([file.tabId, file.fileId])}>
        {(file) => <Document app={app} group={props.group} tabId={file().tabId} source={file()} />}
      </Each>
      <Each of={diffs()} key={(diff) => diff.id}>
        {(data) => (
          <Difference
            app={app}
            spec={data().spec}
            path={data().path}
            tabId={data().id}
            group={props.group}
          />
        )}
      </Each>
      <If when={props.tab.kind === 'git-graph'}>
        <Graph app={app} group={props.group} tabId={props.tab.id} />
      </If>
      <If
        when={
          !chats().length &&
          !checks().length &&
          !conflicts().length &&
          !files().length &&
          !diffs().length &&
          props.tab.kind !== 'git-graph'
        }
      >
        <View class="flex-1 items-center justify-center">
          <Label ink="muted-foreground">{props.tab.entityId}</Label>
        </View>
      </If>
    </View>
  )
}
