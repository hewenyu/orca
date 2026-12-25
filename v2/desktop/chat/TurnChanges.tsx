/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { signal, View, token } from 'nsh'
import { Button } from 'nsh/base'
import {
  nativeChatTurnDiffEditFile,
  NATIVE_CHAT_TURN_DIFF_FILE_LIMIT,
  type NativeChatTurnDiff,
  type NativeChatTurnDiffFile
} from '../../../src/shared/native-chat/tools/native-chat-turn-diffs'
import { Icon, Label, Action } from '../ui/controls'
import { InlineEdit, type EditActions } from './InlineEdit'

function FileChanges(props: EditActions & { file: NativeChatTurnDiffFile }) {
  const expanded = signal(false)
  return (
    <View style={{ gap: 4 }}>
      <Button
        class="flex-row items-center"
        testID="turn-file"
        style={{ gap: 7, minHeight: 25, paddingHorizontal: 9 }}
        onPress={() => expanded.set(!expanded())}
      >
        <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={12} />
        <Icon name="FileCode" size={13} />
        <Label size={12}>{props.file.path.split('/').pop()}</Label>
        <Label size={12} ink="muted-foreground" grow>
          {props.file.path.slice(0, props.file.path.lastIndexOf('/') + 1)}
        </Label>
        <If when={props.file.deleted}>
          <Label ink="muted-foreground" size={12}>
            {tr('Deleted')}
          </Label>
        </If>
        <Label size={12} ink="diff-added">{`+${props.file.added}`}</Label>
        <Label size={12} ink="diff-removed">{`−${props.file.removed}`}</Label>
      </Button>
      <If when={expanded()}>
        <Each of={props.file.edits} key={(edit) => edit.order}>
          {(edit) => (
            <If
              when={nativeChatTurnDiffEditFile(edit())}
              else={
                <Label ink="notice" size={12}>
                  {tr('Patch unavailable')}
                </Label>
              }
            >
              {(patch) => <InlineEdit bodyOnly open={props.open} run={props.run} file={patch()} />}
            </If>
          )}
        </Each>
      </If>
    </View>
  )
}

export function TurnChanges(props: EditActions & { diff: NativeChatTurnDiff }) {
  const expanded = signal(false)
  const limit = signal(NATIVE_CHAT_TURN_DIFF_FILE_LIMIT)
  const count = () => props.diff.files.length
  return (
    <View
      testID="chat-turn-diff"
      style={{
        gap: 1,
        maxWidth: 620,
        width: '100%',
        alignSelf: 'flex-start',
        marginTop: 6,
        borderRadius: 10,
        borderColor: token('border'),
        borderWidth: 1,
        paddingVertical: 4
      }}
    >
      <Button
        testID="toggle-turn-diff"
        class="flex-row items-center"
        style={{ gap: 7, paddingHorizontal: 10, borderRadius: 8, minHeight: 26 }}
        onPress={() => expanded.set(!expanded())}
      >
        <Icon name="FileDiff" size={14} />
        <Label size={12} grow weight={500}>
          {[
            tr('{{count}} files changed', { count: count() }),
            ...(props.diff.truncated ? [tr('Partial')] : [])
          ].join(' · ')}
        </Label>
        <Label size={12} ink="diff-added">{`+${props.diff.added}`}</Label>
        <Label size={12} ink="diff-removed">{`−${props.diff.removed}`}</Label>
        <Icon name={expanded() ? 'ChevronUp' : 'ChevronDown'} size={12} />
      </Button>
      <If when={expanded()}>
        <Each of={props.diff.files.slice(0, limit())} key={(file) => file.path}>
          {(file) => <FileChanges open={props.open} run={props.run} file={file()} />}
        </Each>
        <If when={count() > limit()}>
          <Action
            label={tr('Show more files')}
            onPress={() => limit.update((n) => n + NATIVE_CHAT_TURN_DIFF_FILE_LIMIT)}
          />
        </If>
      </If>
    </View>
  )
}
