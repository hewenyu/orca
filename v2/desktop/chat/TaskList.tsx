/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, token, computed, signal } from 'nsh'
import { Button } from 'nsh/base'
import type { NativeChatTaskList } from '../../../src/shared/native-chat/input/task-lists/native-chat-task-list'
import { Icon, Label } from '../ui/controls'

export function TaskList(props: { list: NativeChatTaskList; compact?: boolean }) {
  const expanded = signal(!props.compact)
  const tasks = () => props.list.tasks
  const done = computed(
    () => tasks().filter((task) => task.status === 'completed' || task.status === 'skipped').length
  )
  return (
    <View
      testID="chat-plan"
      style={{ borderWidth: 1, borderColor: token('border'), borderRadius: 10, padding: 8, gap: 6 }}
    >
      <Button
        class="flex-row items-center"
        style={{ gap: 8, minHeight: 24 }}
        onPress={() => expanded.set(!expanded())}
      >
        <Icon name="ListTodo" size={14} />
        <Label grow weight={500}>
          {tr('Plan')}
        </Label>
        <Label size={12} ink="muted-foreground">{`${done()}/${tasks().length}`}</Label>
        <Icon name={expanded() ? 'ChevronUp' : 'ChevronDown'} size={12} />
      </Button>
      <If when={expanded()}>
        <If when={props.list.explanation}>
          <Label size={12} ink="muted-foreground" lines={6}>
            {props.list.explanation}
          </Label>
        </If>
        <Each of={tasks()}>
          {(task) => (
            <View class="flex-row" style={{ gap: 8, paddingHorizontal: 3, paddingVertical: 2 }}>
              <View style={{ paddingTop: 2 }}>
                <Icon
                  size={14}
                  name={
                    task().status === 'completed'
                      ? 'CircleCheck'
                      : task().status === 'failed'
                        ? 'CircleX'
                        : task().status === 'in_progress'
                          ? 'CircleDashed'
                          : task().status === 'skipped'
                            ? 'Minus'
                            : 'Circle'
                  }
                  ink={
                    task().status === 'completed'
                      ? 'positive'
                      : task().status === 'failed'
                        ? 'destructive'
                        : task().status === 'in_progress'
                          ? 'focus'
                          : 'muted-foreground'
                  }
                />
              </View>
              <Label
                grow
                lines={12}
                ink={
                  task().status === 'completed' || task().status === 'skipped'
                    ? 'muted-foreground'
                    : 'foreground'
                }
              >
                {task().status === 'in_progress'
                  ? task().activeForm || task().content
                  : task().content}
              </Label>
            </View>
          )}
        </Each>
      </If>
    </View>
  )
}
